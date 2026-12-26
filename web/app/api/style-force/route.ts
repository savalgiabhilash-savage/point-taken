import { createServerSupabase } from "@/lib/supabase/server";
import { triggerReoptimize } from "@/lib/reoptimize";

export const runtime = "nodejs";

// "Use my style this week" (Transfers' style panel): when the points-first rule would replace a style's plan with the
// Balanced one, the user can keep their style for the next deadline only. Kept in user_metadata.style_force as { gw }
// and re-planned; the worker (optimize.py _style_forced) skips the fallback for that GW. on=false = back to Balanced.
export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { on?: unknown };
  const on = body.on === true;
  const { data: next } = await sb.from("gw_deadlines").select("gw").gt("deadline", new Date().toISOString()).order("deadline").limit(1);
  const gw = (next?.[0]?.gw as number | undefined) ?? null;
  if (on && gw == null) return Response.json({ error: "No upcoming deadline." }, { status: 400 });
  const { error } = await sb.auth.updateUser({ data: { style_force: on ? { gw } : null } });
  if (error) return Response.json({ error: "Couldn't save." }, { status: 500 });
  const replanning = (await triggerReoptimize({ userId: auth.user.id })).ok;
  return Response.json({ saved: true, replanning, on, gw });
}
