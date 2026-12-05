import { createServerSupabase } from "@/lib/supabase/server";
import { isOwnerEmail } from "@/lib/owner";
import { creditsState } from "@/lib/billing";
import { paymentsMode } from "@/lib/payments";

export const runtime = "nodejs";

// GET /api/billing/state: the signed-in user's plan and credits, and whether they can check out right now.
export async function GET() {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  const mode = paymentsMode();
  if (!auth.user) return Response.json({ signedIn: false, canBuy: false, mode });
  const state = await creditsState(sb);
  const canBuy = mode === "live" || (mode === "test" && isOwnerEmail(auth.user.email));
  return Response.json({ signedIn: true, canBuy, mode, state }, { headers: { "cache-control": "no-store" } });
}
