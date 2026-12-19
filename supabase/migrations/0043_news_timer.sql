-- 0043_news_timer.sql — start the news runs on time (2026-12-19).
-- Run in the Supabase SQL editor. Re-runnable.
--
-- GitHub's scheduler started the 06:30 and 18:30 UTC news runs up to 7 hours late, so injury news reached the plan late.
-- Supabase now starts news.yml itself, like flags.yml and refresh.yml since 0041 (same function, one more name allowed).

create or replace function public.dispatch_workflow(wf text) returns void
language plpgsql security definer set search_path = public as $$
declare
    token text;
begin
    if wf not in ('flags.yml', 'refresh.yml', 'news.yml') then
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

select cron.unschedule(jobid) from cron.job where jobname = 'fpl-news-dispatch';
select cron.schedule('fpl-news-dispatch', '30 6,18 * * *', $$select public.dispatch_workflow('news.yml')$$);

-- Shows the timers: expect fpl-news-dispatch with 30 6,18 * * * and active = true.
select jobname, schedule, active from cron.job order by jobname;
