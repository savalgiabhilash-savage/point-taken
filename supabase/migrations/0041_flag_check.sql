-- 0041_flag_check.sql — FPL injury / availability news within ~20 minutes (2026-12-17).
-- Run in the Supabase SQL editor. Re-runnable.
--
-- GitHub's own scheduler ran the "every 2 hours" refresh only ~4 times a day, so a flag FPL posted at 15:30 reached
-- the app hours later. Supabase now starts the GitHub workflows itself, the same way it has started the pre-deadline
-- run on time since 0011 (pg_cron + pg_net, vault secret github_dispatch_token):
--   * flags.yml every 20 minutes: a light FPL read that updates players' status / chance / news, alerts users whose
--     squad, Free Hit team or planned buys changed, and starts the full refresh when anything moved;
--   * refresh.yml every 2 hours at :20 (its GitHub schedule is removed).
-- data_status holds when each last ran, for the app's "player news checked N min ago" label.

create table if not exists data_status (
    key text primary key,           -- 'flags_checked'
    at  timestamptz not null default now()
);
alter table data_status enable row level security;
drop policy if exists "data_status readable" on data_status;
create policy "data_status readable" on data_status for select using (true);
grant select on data_status to anon, authenticated;

create or replace function public.dispatch_workflow(wf text) returns void
language plpgsql security definer set search_path = public as $$
declare
    token text;
begin
    if wf not in ('flags.yml', 'refresh.yml') then
        raise exception 'dispatch_workflow: % is not allowed', wf;
    end if;
    select decrypted_secret into token from vault.decrypted_secrets where name = 'github_dispatch_token';
    if token is null then
        raise warning 'github_dispatch_token is not in the vault; % not started', wf;
        return;
    end if;
    perform net.http_post(
        url := 'https://api.github.com/repos/savalgiabhilash-savage/point-taken/actions/workflows/' || wf || '/dispatches',
        headers := jsonb_build_object(
            'Authorization', 'Bearer ' || token,
            'Accept', 'application/vnd.github+json',
            'X-GitHub-Api-Version', '2022-11-28',
            'User-Agent', 'point-taken-supabase'),
        body := jsonb_build_object('ref', 'master'));
end $$;

revoke all on function public.dispatch_workflow(text) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname in ('fpl-flags-dispatch', 'fpl-refresh-dispatch');
select cron.schedule('fpl-flags-dispatch', '*/20 * * * *', $$select public.dispatch_workflow('flags.yml')$$);
select cron.schedule('fpl-refresh-dispatch', '20 */2 * * *', $$select public.dispatch_workflow('refresh.yml')$$);
