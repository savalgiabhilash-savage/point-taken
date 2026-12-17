-- PT-12: one paid on-demand optimize at a time. A second click while a run is still pending used to charge again
-- and cancel the first run (optimize.yml cancels in progress per user). /api/optimize records when the paid run
-- started and refuses another until that run's result lands (or 4 minutes pass).
alter table billing add column if not exists optimize_paid_at timestamptz;
