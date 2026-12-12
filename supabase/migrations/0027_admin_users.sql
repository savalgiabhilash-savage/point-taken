-- 0027: admin_users() — the Control room's user list (owner only, like admin_stats in 0020).
-- One row per account: name (from the sign-in provider, e.g. Google), email, FPL team id, when they joined and
-- when they were last active. "Last active" is the latest of: last sign-in, last session refresh (Supabase
-- refreshes a signed-in session about hourly while the app is open) and profiles.last_seen_at (set by the
-- middleware at most every 6 hours). So it is accurate to about an hour, not to the minute.
create or replace function admin_users() returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'savalgiabhilash@gmail.com' then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select jsonb_agg(r order by r.last_active desc nulls last)
    from (
      select u.email,
             coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name') as name,
             p.fpl_entry_id as team_id,
             u.created_at as joined,
             greatest(u.last_sign_in_at, p.last_seen_at,
                      (select max(s.updated_at) from auth.sessions s where s.user_id = u.id)) as last_active
      from auth.users u
      left join profiles p on p.id = u.id
      order by last_active desc nulls last
      limit 500
    ) r
  ), '[]'::jsonb);
end;
$$;

revoke all on function admin_users() from public, anon;
grant execute on function admin_users() to authenticated;
