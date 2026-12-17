-- PT-6: log each player's FPL availability flag at the deadline with the prediction, so start chances for flagged
-- players (75% / 50% / 25% doubtful, injured, suspended) can be checked against who actually started and the
-- adjustment learned from outcomes (shadow mode first, like the other live factors). The start chance itself is
-- already in prediction_log.lab -> p_start.
alter table prediction_log add column if not exists status text;
alter table prediction_log add column if not exists chance smallint;
