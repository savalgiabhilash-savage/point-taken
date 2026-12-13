import type { SupabaseClient } from "@supabase/supabase-js";

// Referral credits (migration 0028). /r/<code> drops the inviter's code in a cookie; after sign-in the server
// calls claim_referral, which records the friend (new accounts only). Both get the credits once the friend
// connects a team. Amounts must match the migration.
export const REF_COOKIE = "pt_ref";
export const REFERRAL_CREDITS = 20; // each, top-up credits that never expire
export const REFERRAL_CAP = 10; // friends an inviter can earn for

const CODE = /^[a-f0-9]{8}$/;
export const validCode = (c: string | undefined | null) => (c && CODE.test(c) ? c : null);

/** Claim the invite in the cookie for the signed-in user. Never throws; a bad or used code just does nothing. */
export async function claimReferral(sb: SupabaseClient, code: string | undefined | null): Promise<void> {
  const c = validCode(code);
  if (!c) return;
  try {
    await sb.rpc("claim_referral", { c });
  } catch {
    // before migration 0028, or a network blip: the invite is skipped, sign-in carries on
  }
}
