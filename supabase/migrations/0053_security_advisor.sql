-- Supabase Security Advisor clean-up (checklist item 14, 2027-01-01). 18 warnings; this fixes the 4 that are real
-- and pins the search path on the other 2 functions. What stays, and why:
--   * 10 "signed-in users can execute SECURITY DEFINER" (admin_*, claim_referral, credits_state, delete_my_account,
--     my_referral, redeem_access_code, spend_credits, track_page): the app calls these as the signed-in user on
--     purpose; each one acts only on auth.uid() or refuses anyone but owner_uid() (migration 0035).
--   * pg_net in public: pg_net can't be moved to another schema, and dropping it would break the deadline timer
--     (migration 0011). Its functions already live in the net schema.
--   * Leaked password protection: a dashboard switch (Authentication > Attack Protection), not SQL.

-- 1. Trigger functions: triggers run them without an EXECUTE check, so nobody needs to call them directly.
revoke execute on function public.referral_on_team() from public, anon, authenticated;
revoke execute on function public.trial_on_team() from public, anon, authenticated;

-- 2. Fixed search path, so a look-alike object in another schema can never be picked up instead.
alter function public.billing_is_owner() set search_path = public;
alter function public.owner_uid() set search_path = public;
