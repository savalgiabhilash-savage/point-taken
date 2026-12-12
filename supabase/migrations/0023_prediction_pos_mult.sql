-- The position calibration multiplier applied to each logged prediction, so predict.py fits the next
-- multiplier on the model's own output instead of on already-calibrated numbers.
alter table prediction_log add column if not exists pos_mult real;
