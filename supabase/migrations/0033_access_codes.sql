-- 0033_access_codes.sql: access codes that give full access (Pro) to a limited number of accounts. Run after 0032.
-- Re-runnable.
--
-- The owner creates a code in the SQL editor (codes are NOT kept in this file: the repo is public), e.g.
--   insert into access_codes (code, max_uses, pro_until, note) values ('ABCD-1234', 5, '2027-07-31', 'friends');
-- A signed-in user enters it in Settings → Plan & credits (api/billing/redeem → redeem_access_code). The first
-- max_uses accounts get Pro until pro_until (billing.pro_status = 'code'); after that the code is full.
-- One use per account; a user who already has Pro for longer keeps it. Check uses:
--   select * from access_code_uses order by used_at;

create table if not exists access_codes (
    code        text primary key,                 -- stored upper-case
    max_uses    integer not null default 5,
    pro_until   timestamptz not null,
    note        text,
    active      boolean not null default true,
    created_at  timestamptz not null default now()
);
alter table access_codes enable row level security;  -- no policies: only redeem_access_code reads it

create table if not exists access_code_uses (
    code     text not null references access_codes(code) on delete cascade,
    user_id  uuid not null references auth.users(id) on delete cascade,
    used_at  timestamptz not null default now(),
    primary key (code, user_id)
);
alter table access_code_uses enable row level security;  -- no policies

create or replace function redeem_access_code(c text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  k access_codes;
  n integer;
begin
  if uid is null then raise exception 'not signed in'; end if;
  -- the row lock makes concurrent redeems queue, so the cap can't be passed
  select * into k from access_codes where code = upper(trim(coalesce(c, ''))) and active for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  if exists (select 1 from access_code_uses where code = k.code and user_id = uid) then
    return jsonb_build_object('ok', true, 'already', true, 'pro_until', k.pro_until);
  end if;
  if k.pro_until <= now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  select count(*) into n from access_code_uses where code = k.code;
  if n >= k.max_uses then return jsonb_build_object('ok', false, 'reason', 'full'); end if;
  insert into access_code_uses (code, user_id) values (k.code, uid);
  insert into billing (user_id, pro_until, pro_status) values (uid, k.pro_until, 'code')
    on conflict (user_id) do update
      set pro_until = greatest(coalesce(billing.pro_until, now()), excluded.pro_until),
          pro_status = case when billing.pro_until > excluded.pro_until then billing.pro_status else 'code' end,
          updated_at = now();
  return jsonb_build_object('ok', true, 'pro_until', k.pro_until);
end $$;
revoke all on function redeem_access_code(text) from public, anon;
grant execute on function redeem_access_code(text) to authenticated;
