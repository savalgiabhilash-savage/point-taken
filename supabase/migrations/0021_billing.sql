-- 0021_billing.sql: plans and credits (Dodo Payments), and users' own Claude API keys. Run in the Supabase SQL editor.
-- Re-runnable.
--
-- Credits pay for what costs us money: 1 Ask AI question = 1 credit, a screenshot import = 2, an
-- "Optimize my squad" run = 1. Every account gets a monthly allowance (Free 20, Pro 200, reset on the 1st, UTC);
-- top-up credits are spent after the allowance and never expire. The owner is never charged.
-- Plans: Pro (monthly subscription) until pro_until; Own key (season pass) until own_key_until, which uses the
-- user's own Claude key for AI and needs no credits. Only the Dodo Payments webhook (service role) writes plans
-- and top-ups; users can read their own row and spend their own credits, nothing else.

create table if not exists billing (
    user_id             uuid primary key references auth.users(id) on delete cascade,
    pro_until           timestamptz,          -- Pro is active while this is in the future
    pro_status          text,                 -- Dodo subscription status (active, on_hold, cancelled, expired...)
    own_key_until       timestamptz,          -- Own-key season pass end
    topup_credits       integer not null default 0,
    period              text,                 -- 'YYYY-MM' the `used` count belongs to
    used                integer not null default 0,
    pay_customer_id     text,                 -- Dodo customer id (opens the customer portal: manage / cancel)
    pay_subscription_id text,
    updated_at          timestamptz not null default now()
);
alter table billing enable row level security;
drop policy if exists billing_select_own on billing;
create policy billing_select_own on billing for select using (auth.uid() = user_id);

-- Users' own Claude API keys, AES-256-GCM encrypted by the web server (KEY_ENCRYPTION_SECRET). RLS on with no
-- policies: only the server (service role) can read or write; the browser never sees a key.
create table if not exists user_keys (
    user_id     uuid primary key references auth.users(id) on delete cascade,
    ciphertext  text not null,
    last4       text not null,
    updated_at  timestamptz not null default now()
);
alter table user_keys enable row level security;

-- Webhook de-duplication (Dodo retries; keyed by the webhook-id header).
create table if not exists pay_events (
    id          text primary key,
    event       text not null,
    created_at  timestamptz not null default now()
);
alter table pay_events enable row level security;

-- AI calls paid by the user's own key don't count toward our spend.
alter table ai_usage add column if not exists own_key boolean not null default false;

create or replace function billing_is_owner() returns boolean
language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = 'savalgiabhilash@gmail.com'
$$;

-- The signed-in user's plan and credits.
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
    'has_key', exists (select 1 from user_keys k where k.user_id = uid),
    'key_last4', (select k.last4 from user_keys k where k.user_id = uid)
  );
end $$;

-- Spend n credits (monthly allowance first, then top-ups); returns the new state, with ok = false (and nothing
-- spent) if there aren't enough. The owner is never charged.
create or replace function spend_credits(n integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  b billing;
  cur text := to_char(now() at time zone 'utc', 'YYYY-MM');
  allowance integer; used_now integer; from_month integer; from_topup integer;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if n is null or n < 1 or n > 10 then raise exception 'bad amount'; end if;
  if billing_is_owner() then return credits_state() || jsonb_build_object('ok', true); end if;
  insert into billing (user_id) values (uid) on conflict do nothing;
  select * into b from billing where user_id = uid for update;
  allowance := case when b.pro_until is not null and b.pro_until > now() then 200 else 20 end;
  used_now := case when b.period = cur then b.used else 0 end;
  if greatest(allowance - used_now, 0) + b.topup_credits < n then
    return credits_state() || jsonb_build_object('ok', false);
  end if;
  from_month := least(n, greatest(allowance - used_now, 0));
  from_topup := n - from_month;
  update billing set period = cur, used = used_now + from_month, topup_credits = topup_credits - from_topup,
                     updated_at = now()
   where user_id = uid;
  return credits_state() || jsonb_build_object('ok', true);
end $$;

revoke all on function credits_state() from public, anon;
revoke all on function spend_credits(integer) from public, anon;
grant execute on function credits_state() to authenticated;
grant execute on function spend_credits(integer) to authenticated;

-- Control room: add plan counts; AI spend excludes calls on users' own keys.
create or replace function admin_stats() returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'savalgiabhilash@gmail.com' then
    raise exception 'not allowed';
  end if;
  return jsonb_build_object(
    'users', (select count(*) from auth.users),
    'active_7d', (select count(*) from auth.users u where u.last_sign_in_at > now() - interval '7 days'
                    or exists (select 1 from auth.sessions s where s.user_id = u.id and s.updated_at > now() - interval '7 days')),
    'active_30d', (select count(*) from auth.users u where u.last_sign_in_at > now() - interval '30 days'
                    or exists (select 1 from auth.sessions s where s.user_id = u.id and s.updated_at > now() - interval '30 days')),
    'with_team', (select count(distinct user_id) from user_team_state where user_id is not null),
    'planners', (select count(*) from planner),
    'push', (select count(*) from push_subscriptions),
    'ai_uses_month', (select count(*) from ai_usage where created_at >= date_trunc('month', now())),
    'ai_usd_month', (select coalesce(sum(cost_usd), 0) from ai_usage where created_at >= date_trunc('month', now()) and not own_key),
    'ai_usd_all', (select coalesce(sum(cost_usd), 0) from ai_usage where not own_key),
    'db_bytes', pg_database_size(current_database()),
    'last_projection', (select max(generated_at) from projections),
    'last_optimize', (select max(created_at) from optimizer_runs),
    'optimizer_runs', (select count(*) from optimizer_runs),
    'pro_users', (select count(*) from billing where pro_until > now()),
    'own_key_users', (select count(*) from billing where own_key_until > now()),
    'keys_saved', (select count(*) from user_keys)
  );
end;
$$;
revoke all on function admin_stats() from public, anon;
grant execute on function admin_stats() to authenticated;
