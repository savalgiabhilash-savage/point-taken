import { createServerSupabase } from "@/lib/supabase/server";
import { triggerReoptimize } from "@/lib/reoptimize";

export const runtime = "nodejs";

// "I've made these changes in FPL" (the This week card, or the Yes button on the reminder; public/sw.js). FPL keeps
// transfers private until the deadline, so the user tells us. Kept in user_metadata.fpl_done as the plan's signature
// (lib/this-week.ts planSig, same as worker notify.py plan_sig); reminders stop while it matches the current plan.
export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { sig?: unknown };
  const sig = typeof body.sig === "string" && /^\d+\|[\w ,|]*$/.test(body.sig) && body.sig.length < 400 ? body.sig : null;
  const { error } = await sb.auth.updateUser({ data: { fpl_done: sig } }); // null = undo
  if (error) return Response.json({ error: "Couldn't save." }, { status: 500 });
  // Re-plan from the squad after these moves now, so every screen (which reads the plan's confirmed moves) agrees
  // within minutes instead of at the next 2-hourly refresh.
  const replanning = (await triggerReoptimize({ userId: auth.user.id })).ok;
  return Response.json({ saved: true, replanning });
}
