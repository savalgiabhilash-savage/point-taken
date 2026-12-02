-- 0020_admin_stats.sql: live numbers for the owner-only Control room (/control). One read-only function that
-- counts across all accounts (which RLS otherwise hides), callable by signed-in users but answering only the
-- owner. Security definer so it can read auth.users and every user's rows; it returns counts and sizes, never
-- anyone's data.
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
    -- active = signed in, or refreshed a session, in the window
    'active_7d', (select count(*) from auth.users u where u.last_sign_in_at > now() - interval '7 days'
                    or exists (select 1 from auth.sessions s where s.user_id = u.id and s.updated_at > now() - interval '7 days')),
    'active_30d', (select count(*) from auth.users u where u.last_sign_in_at > now() - interval '30 days'
                    or exists (select 1 from auth.sessions s where s.user_id = u.id and s.updated_at > now() - interval '30 days')),
    'with_team', (select count(distinct user_id) from user_team_state where user_id is not null),
    'planners', (select count(*) from planner),
    'push', (select count(*) from push_subscriptions),
    'ai_uses_month', (select count(*) from ai_usage where created_at >= date_trunc('month', now())),
    'ai_usd_month', (select coalesce(sum(cost_usd), 0) from ai_usage where created_at >= date_trunc('month', now())),
    'ai_usd_all', (select coalesce(sum(cost_usd), 0) from ai_usage),
    'db_bytes', pg_database_size(current_database()),
    'last_projection', (select max(generated_at) from projections),
    'last_optimize', (select max(created_at) from optimizer_runs),
    'optimizer_runs', (select count(*) from optimizer_runs)
  );
end;
$$;
revoke all on function admin_stats() from public, anon;
grant execute on function admin_stats() to authenticated;
