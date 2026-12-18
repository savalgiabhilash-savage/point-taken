-- 0042_news_feed.sql — a permanent news store and each user's news feed (2026-12-18).
-- Run in the Supabase SQL editor. Re-runnable.
--
-- Until now an alert's text was never kept: push_log holds only a code, players.news is overwritten when FPL changes
-- it, and news_sentiment is replaced on every news run. Now each event is saved once and never rewritten:
--   * player_news: one row per event about a player (FPL flag, return, article), with the gameweek it belongs to and
--     his projection before and after it. Public, for the all-players feed and the player profile;
--   * user_news: which events matter to which user and why (squad, Free Hit team, planned buy), whether it was sent
--     as a notification, and when they saw it.
-- Written by the worker (worker/fpl_worker/newsfeed.py) with the service key.

create table if not exists player_news (
    id         bigint generated always as identity primary key,
    ref        text not null unique,        -- the same event is stored once
    player_id  integer not null references players(fpl_id) on delete cascade,
    gw         integer,                     -- the gameweek it belongs to (last deadline to next deadline)
    kind       text not null check (kind in ('flag', 'return', 'article')),
    status     text,                        -- flag / return: FPL status and chance of playing
    chance     integer,
    title      text not null,
    detail     text,                        -- FPL's own note
    sentiment  text,                        -- article: Claude's read
    source     text not null,
    url        text,
    at         timestamptz not null,        -- when FPL posted it / the article was published
    xp_gw      integer,                     -- his projection for this GW, before and after the event
    xp_before  numeric,
    xp_after   numeric,
    created_at timestamptz not null default now()
);
create index if not exists player_news_player on player_news (player_id, at desc);
create index if not exists player_news_at on player_news (at desc);
alter table player_news enable row level security;
drop policy if exists player_news_read on player_news;
create policy player_news_read on player_news for select using (true);
revoke all on player_news from anon, authenticated;
grant select on player_news to anon, authenticated;

-- Each player's latest FPL status event, to spot changes.
create or replace view player_news_status with (security_invoker = true) as
select distinct on (player_id) id, player_id, kind, status, chance, detail, at
from player_news where kind in ('flag', 'return')
order by player_id, id desc;
revoke all on player_news_status from anon, authenticated;
grant select on player_news_status to anon, authenticated;

create table if not exists user_news (
    user_id    uuid not null references auth.users(id) on delete cascade,
    news_id    bigint not null references player_news(id) on delete cascade,
    gw         integer,                     -- the gameweek it reached the user
    reason     text not null,               -- 'your squad' | 'your Free Hit team' | 'plan buys GW17'
    sent       boolean not null default false, -- went out as a notification
    seen_at    timestamptz,
    created_at timestamptz not null default now(),
    primary key (user_id, news_id)
);
alter table user_news enable row level security;
drop policy if exists user_news_read on user_news;
create policy user_news_read on user_news for select using (auth.uid() = user_id);
drop policy if exists user_news_seen on user_news;
create policy user_news_seen on user_news for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- Users may only mark their own items as seen.
revoke all on user_news from anon, authenticated;
grant select on user_news to authenticated;
grant update (seen_at) on user_news to authenticated;
