-- Notification log (2027-01-01): every push the worker sends (deadline, "made your changes?", plan change, player
-- status, news, trial) is written here first, with what it's about, why, and the numbers behind it (detail). The
-- bell in the app header shows the latest 5, /notifications lists them all, /notifications/<id> shows one in full.
-- Plan states the user wasn't alerted about (the first plan of a GW, a plan after their squad changed) are kept with
-- shown = false: they are the baseline the next plan change is compared with ("Dango 24.1 -> 21.0 xPts since").
-- Written by the worker (worker/fpl_worker/notify.py) with the service key.

create table if not exists notifications (
    id          bigint generated always as identity primary key,
    user_id     uuid not null references auth.users(id) on delete cascade,
    kind        text not null,              -- 'plan' | 'deadline' | 'confirm' | 'flag' | 'lineup' | 'news' | 'trial'
    gw          integer,
    title       text not null,
    body        text not null default '',   -- the push text, reason first
    detail      jsonb not null default '{}',-- what changed, why, numbers (shape per kind, see notify.py)
    url         text,                       -- where the notification's action goes (the page to act on)
    shown       boolean not null default true,  -- false = baseline only, never listed
    devices     integer not null default 0, -- devices the push reached
    created_at  timestamptz not null default now(),
    read_at     timestamptz
);
create index if not exists notifications_user_time on notifications (user_id, created_at desc);

alter table notifications enable row level security;
drop policy if exists notifications_read on notifications;
create policy notifications_read on notifications for select using ((select auth.uid()) = user_id);
drop policy if exists notifications_mark_read on notifications;
create policy notifications_mark_read on notifications for update
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
-- Users may only read their own and mark them read.
revoke all on notifications from anon, authenticated;
grant select on notifications to authenticated;
grant update (read_at) on notifications to authenticated;
