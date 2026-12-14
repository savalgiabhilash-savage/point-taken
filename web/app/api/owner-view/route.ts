import { createServerSupabase } from "@/lib/supabase/server";
import { isOwnerEmail } from "@/lib/owner";
import { triggerReoptimize } from "@/lib/reoptimize";

export const runtime = "nodejs";

// Owner only: see the app as a free user or as Pro (migration 0032: user_metadata.view_as, read by has_access() and
// credits_state()). Re-plans, so the stored plan matches the view (free = this week only).
export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user || !isOwnerEmail(auth.user.email)) return Response.json({ error: "Not found" }, { status: 404 });
  const { view } = (await req.json().catch(() => ({}))) as { view?: string };
  if (view !== "free" && view !== "pro") return Response.json({ error: "view must be free or pro" }, { status: 400 });
  const { error } = await sb.auth.updateUser({ data: { view_as: view } });
  if (error) return Response.json({ error: "Couldn't switch." }, { status: 500 });
  const replanning = (await triggerReoptimize({ userId: auth.user.id })).ok;
  return Response.json({ ok: true, view, replanning });
}
