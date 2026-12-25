-- 0047: Prediction scorecard and hypothesis ledger (owner-only; shown in the Control room).
--
-- scorecard: written by the worker (fpl_worker/scorecard.py, run at the end of predict --run, service role).
--   gw = 1..38: that gameweek's card (status ok / missing / invalid, RMSE, raw RMSE with the corrections divided
--   out, bias, by position, minutes, top 20, top pick, error by part). gw = 0: the season summary (missing and
--   invalid GWs, share of error by part, each live learner's walk-forward verdict, the next hypothesis).
-- hypotheses: the ledger. One idea is tested at a time; the next opens only when the current one is proved or
--   rejected. Edited by hand (SQL editor) or by Claude through the worker; status open / testing / proved / rejected.
-- No policies: only the service role reads or writes (the Control room uses it after its owner check).
create table if not exists scorecard (
  gw         integer primary key,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists hypotheses (
  id      text primary key,
  sort    integer not null,
  claim   text not null,
  test    text not null,
  bar     text not null,
  status  text not null default 'open' check (status in ('open', 'testing', 'proved', 'rejected')),
  result  text,
  opened  date not null default current_date,
  closed  date
);

alter table scorecard enable row level security;
alter table hypotheses enable row level security;

insert into hypotheses (id, sort, claim, test, bar, status) values
  ('R1', 1, 'A fixed player order makes the planner give the same plan for the same inputs',
   'Season replay twice on the same code (A/A), 2023/24-2025/26, 8-GW plan with chips',
   'Both runs identical, and no fewer points than the current planner (7,648)', 'proved'),
  ('L1', 2, 'The prediction log is complete and sound every gameweek',
   'Scorecard log health: no missing or invalid GW from GW17 on',
   'Every finished GW from GW17 has a valid snapshot', 'testing'),
  ('L2', 3, 'The live learners improve predictions out of sample',
   'Scorecard walk-forward: each learner fitted on earlier GWs vs weight 0 on the next GW',
   'Helps in at least 60% of GWs with lower total error; flagged if worse 4 GWs in a row', 'testing'),
  ('H1', 4, 'Keeper shot-stopping adds accuracy: save rate from shots on target faced (football-data.co.uk) vs goals let in, shrunk',
   'xPts backtest 2023/24-2025/26 plus the season in progress',
   'Beats rules-v9 on RMSE without hurting top-20 points or captain picks', 'open'),
  ('H2', 5, 'Score state matters: teams leading at half-time (football-data.co.uk) concede less and attack less late',
   'xPts backtest, opened only after H1 is decided', 'Same bar as H1', 'open'),
  ('H3', 6, 'Finishing skill lasts across seasons: goals per shot on target beyond xG, shrunk',
   'xPts backtest, opened only after H2 is decided', 'Same bar as H1', 'open')
on conflict (id) do nothing;

update hypotheses set result = 'A/A replay identical in all three seasons: 2,613 · 2,731 · 2,318 = 7,662 (was 7,648)',
  closed = '2026-12-25' where id = 'R1' and result is null;
