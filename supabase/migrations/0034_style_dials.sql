-- 0034_style_dials.sql: play style as four dials (PS-1). Run after 0033. Re-runnable.
--
-- profiles.style_dials = {"captain", "hits", "rotation", "template"}, each -1 / 0 / 1: one per quiz answer (Q2-Q5),
-- fine-tunable in Settings -> Play style. The optimizer plans with them (worker/fpl_worker/risk.py). Safe / Balanced /
-- Bold are presets (all -1 / 0 / +1); profiles.risk keeps the nearest preset as a summary. Null = use profiles.risk.
-- Existing RLS on profiles (0004) already limits each user to their own row.

alter table profiles add column if not exists style_dials jsonb;
