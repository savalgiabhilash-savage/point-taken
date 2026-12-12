-- 1. Credits are now charged BEFORE paid work runs (spend_credits is atomic, so parallel requests can't share one
--    credit); when the work then fails, the server gives them back with refund_credits. Service role only: a
--    user must never be able to call it.
create or replace function refund_credits(uid uuid, n integer) returns void
language plpgsql security definer set search_path = public as $$
declare
  cur text := to_char(now() at time zone 'utc', 'YYYY-MM');
begin
  if uid is null or n is null or n < 1 or n > 10 then raise exception 'bad refund'; end if;
  -- This month's allowance first (undo the usage), any rest back to top-ups.
  update billing
     set topup_credits = topup_credits + greatest(n - case when period = cur then least(used, n) else 0 end, 0),
         used = case when period = cur then greatest(used - n, 0) else used end,
         updated_at = now()
   where user_id = uid;
end $$;
revoke all on function refund_credits(uuid, integer) from public, anon, authenticated;
grant execute on function refund_credits(uuid, integer) to service_role;

-- 2. Pre-deadline run: retry when GitHub didn't accept the request. pg_net is asynchronous, so the request id is
--    kept and checked on the next 5-minute tick; anything but 204 (GitHub's "started") clears dispatched_at so
--    the run is requested again while the deadline is still 70-110 minutes away.
alter table gw_deadlines add column if not exists dispatch_request bigint;

create or replace function public.dispatch_deadline_run() returns void
language plpgsql security definer set search_path = public as $$
declare
    due record;
    sent record;
    code integer;
    token text;
begin
    -- Check the last request (still within the retry window).
    for sent in select gw, dispatch_request from gw_deadlines
                 where dispatch_request is not null and dispatched_at is not null
                   and deadline > now() + interval '70 minutes' loop
        select status_code into code from net._http_response where id = sent.dispatch_request;
        if found and coalesce(code, 0) <> 204 then
            raise warning 'pre-deadline run for GW% not accepted by GitHub (status %); retrying', sent.gw, code;
            update gw_deadlines set dispatched_at = null, dispatch_request = null where gw = sent.gw;
        end if;
    end loop;

    select gw, deadline into due from gw_deadlines
     where deadline between now() + interval '70 minutes' and now() + interval '110 minutes'
       and (dispatched_at is null or dispatched_at < deadline - interval '3 hours')
     order by deadline limit 1;
    if not found then
        return;
    end if;
    select decrypted_secret into token from vault.decrypted_secrets where name = 'github_dispatch_token';
    if token is null then
        raise warning 'github_dispatch_token is not in the vault; pre-deadline run for GW% not requested', due.gw;
        return;
    end if;
    update gw_deadlines
       set dispatched_at = now(),
           dispatch_request = net.http_post(
               url := 'https://api.github.com/repos/savalgiabhilash-savage/point-taken/actions/workflows/deadline.yml/dispatches',
               headers := jsonb_build_object(
                   'Authorization', 'Bearer ' || token,
                   'Accept', 'application/vnd.github+json',
                   'X-GitHub-Api-Version', '2022-11-28',
                   'User-Agent', 'point-taken-supabase'),
               body := jsonb_build_object('ref', 'master'))
     where gw = due.gw;
end $$;

revoke all on function public.dispatch_deadline_run() from public, anon, authenticated;

-- 3. Top-ups added (or taken back on a refund) in one statement, so a spend or a second webhook at the same moment
--    can't be lost to a read-then-write. Service role only (the payment webhook).
create or replace function add_topup(uid uuid, delta integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if uid is null or delta is null then raise exception 'bad top-up'; end if;
  insert into billing (user_id) values (uid) on conflict do nothing;
  update billing set topup_credits = greatest(0, topup_credits + delta), updated_at = now() where user_id = uid;
end $$;
revoke all on function add_topup(uuid, integer) from public, anon, authenticated;
grant execute on function add_topup(uuid, integer) to service_role;
