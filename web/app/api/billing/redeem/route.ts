import { createServerSupabase } from "@/lib/supabase/server";
import { triggerReoptimize } from "@/lib/reoptimize";

export const runtime = "nodejs";

// POST /api/billing/redeem {code}: an access code (migration 0033) gives this account Pro until the code's date,
// for the first max_uses accounts. Then the worker re-makes the user's plan as a full Pro plan.
const REASONS: Record<string, string> = {
  unknown: "That code isn't valid.",
  full: "That code has been used by all its accounts.",
  expired: "That code has expired.",
};

export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const { code } = (await req.json().catch(() => ({}))) as { code?: string };
  if (!code?.trim()) return Response.json({ error: "Enter a code." }, { status: 400 });
  const { data, error } = await sb.rpc("redeem_access_code", { c: code.slice(0, 64) });
  if (error) return Response.json({ error: "Couldn't check the code just now. Please try again." }, { status: 503 });
  const r = data as { ok: boolean; reason?: string; already?: boolean; pro_until?: string };
  if (!r.ok) return Response.json({ error: REASONS[r.reason ?? ""] ?? "That code isn't valid." }, { status: 400 });
  if (!r.already) await triggerReoptimize({ userId: auth.user.id });
  return Response.json({ ok: true, already: !!r.already, pro_until: r.pro_until });
}
