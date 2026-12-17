-- The chip the user has already activated in FPL for the next deadline. FPL's public API only reveals a chip after
-- the deadline, so the user tells us (Optimizer → "Chip played this GW"). The optimizer fixes it in that GW and
-- plans the rest around it; a value for an earlier GW is ignored.
alter table profiles add column if not exists active_chip text
  check (active_chip is null or active_chip in ('wildcard', 'freehit', 'bboost', '3xc'));
alter table profiles add column if not exists active_chip_gw smallint;
