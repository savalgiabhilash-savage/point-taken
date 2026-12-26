import crypto from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Server-only billing helpers: credits (via the user's own session, RLS + security-definer functions from
// migration 0021), the service-role client (webhook, own keys) and own-key encryption.

const clean = (v: string | undefined) => [...(v ?? "")].filter((c) => c.charCodeAt(0) !== 0xfeff).join("").trim();

export type CreditsState = {
  owner: boolean; plan: "free" | "pro" | "own_key"; pro: boolean; own_key: boolean;
  allowance: number; used: number; monthly_left: number; topup: number; left: number;
  pro_until: string | null; pro_status: string | null; own_key_until: string | null; can_manage: boolean;
  has_key: boolean; key_last4: string | null; ok?: boolean;
  // Pro features (migration 0030): owner, paid Pro or the free trial. Undefined before 0030 → treated as access.
  access?: boolean; trial?: boolean; trial_until?: string | null; pay_source?: string | null;
};

/** Pro features for the signed-in user (paywall gates). Fails open before migration 0030 (old, all-free app). */
export async function proAccess(sb: SupabaseClient): Promise<{ access: boolean; state: CreditsState | null }> {
  const { data, error } = await sb.rpc("credits_state");
  // Fail closed on a temporary error; only a database without credits_state at all (42883) means the old all-free app.
  if (error) return { access: error.code === "42883", state: null };
  const state = data as CreditsState;
  return { access: state?.access ?? true, state };
}

export async function creditsState(sb: SupabaseClient): Promise<CreditsState | null> {
  const { data, error } = await sb.rpc("credits_state");
  return error ? null : (data as CreditsState);
}

/** Spend n credits for the signed-in user. ok = false when they don't have enough (nothing is spent). */
export async function spendCredits(sb: SupabaseClient, n: number): Promise<CreditsState | null> {
  const { data, error } = await sb.rpc("spend_credits", { n });
  return error ? null : (data as CreditsState);
}

/** Charge n credits BEFORE the paid work runs. spend_credits is atomic (row lock), so parallel requests can't
 *  all pass a balance check and share one credit. Returns the new state, or the Response to send instead:
 *  out of credits (402), or credits couldn't be checked (503: fail closed, never run paid work for free). */
export async function chargeFirst(sb: SupabaseClient, n: number): Promise<CreditsState | Response> {
  const st = await spendCredits(sb, n);
  if (!st) return Response.json({ error: "Couldn't check your credits just now. Please try again." }, { status: 503 });
  return st.ok === false ? outOfCredits(n) : st;
}

/** Give back n credits charged by chargeFirst when the paid work then failed (service role: users can't call it). */
export async function refundCredits(userId: string, n: number): Promise<void> {
  try {
    const { error } = await adminClient().rpc("refund_credits", { uid: userId, n });
    if (error) console.error("refund_credits failed", error.message);
  } catch (err) {
    console.error("refund_credits failed", err);
  }
}

/** The reply when a user is out of credits (402); the UI shows it with a link to /pricing. */
export const outOfCredits = (need: number) =>
  Response.json(
    { error: `You're out of credits (this needs ${need}). Upgrade to Pro, buy a top-up, or use your own Claude key: see Pricing.`, upgrade: true },
    { status: 402 },
  );

/** Service-role client: bypasses RLS. Server-side only (webhook, own keys); never send its results unfiltered. */
export function adminClient(): SupabaseClient {
  const url = clean(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const key = clean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !key) throw new Error("SUPABASE_SERVICE_ROLE_KEY isn't set on the server.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// Own Claude keys: AES-256-GCM with a 32-byte server secret (KEY_ENCRYPTION_SECRET, base64). Stored as
// base64(iv | tag | ciphertext). The browser only ever sees the last 4 characters.
function secret(): Buffer {
  const s = Buffer.from(clean(process.env.KEY_ENCRYPTION_SECRET), "base64");
  if (s.length !== 32) throw new Error("KEY_ENCRYPTION_SECRET must be 32 bytes, base64.");
  return s;
}
export function encryptKey(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", secret(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
}
function decryptKey(stored: string): string {
  const b = Buffer.from(stored, "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", secret(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

/** The user's own Claude key, if their Own-key pass is active and a key is saved; otherwise null. */
export async function ownKeyFor(state: CreditsState | null, userId: string): Promise<string | null> {
  if (!state?.own_key || !state.has_key) return null;
  try {
    const { data } = await adminClient().from("user_keys").select("ciphertext").eq("user_id", userId).maybeSingle();
    return data?.ciphertext ? decryptKey(data.ciphertext) : null;
  } catch {
    return null;
  }
}
