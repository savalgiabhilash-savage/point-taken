-- 0046: Follow the experts, phases 2 and 3. Written by the worker (fpl_worker/experts.py, service role); everyone reads.
--
-- top_crowd: once per GW after its deadline, a sample of FPL's overall top 1,000 (league 314, pages 1-20).
--   picks:  [{id, own, start, cap, in, out}] counts across the sample (own = in the 15 they fielded this GW,
--           start = in the XI, cap = captain, in / out = bought / sold this GW, Free Hit squads' moves left out)
--   chips:  {chip: managers who played it this GW}
--   points: {gw: average points net of hits} over the season, for the same managers (the Scoreboard)
-- expert_tips: the curated creators' YouTube videos (web/lib/influencers.json), with the picks Claude Haiku reads from
--   each title and description. Only the title, link and picks are kept, never the description.
--   picks: [{kind: buy|sell|captain|chip|hold|avoid|consider, player, player_id, chip}] (consider = named only as an option)
create table if not exists top_crowd (
  gw         integer primary key,
  sample     integer not null,
  picks      jsonb not null,
  chips      jsonb not null default '{}'::jsonb,
  points     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists expert_tips (
  id           bigint generated always as identity primary key,
  entry        integer not null,
  url          text not null unique,
  title        text not null,
  published_at timestamptz not null,
  gw           integer,
  picks        jsonb not null default '[]'::jsonb,
  line         text,
  created_at   timestamptz not null default now()
);
create index if not exists expert_tips_entry on expert_tips (entry, published_at desc);

alter table top_crowd enable row level security;
alter table expert_tips enable row level security;
drop policy if exists top_crowd_public_read on top_crowd;
create policy top_crowd_public_read on top_crowd for select using (true);
drop policy if exists expert_tips_public_read on expert_tips;
create policy expert_tips_public_read on expert_tips for select using (true);
