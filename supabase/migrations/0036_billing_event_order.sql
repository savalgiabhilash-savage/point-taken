-- PT-10: Dodo can deliver subscription events out of order (a retried old "active" after "cancelled"). The webhook
-- stores the time of the last subscription event it applied and ignores any older one.
alter table billing add column if not exists sub_event_at timestamptz;
