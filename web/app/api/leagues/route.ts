import { createServerSupabase } from "@/lib/supabase/server";
import { myLeagues } from "@/lib/rivals";

export const runtime = "nodejs";

// The user's private mini-leagues (50 managers or fewer), for the "which leagues do you want to win?" picker.
export async function GET() {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  // From the profile: the newest squad row can be a screenshot upload, which has no team ID.
  const { data } = await sb.from("profiles").select("fpl_entry_id").eq("id", auth.user.id).maybeSingle();
  const entry = (data?.fpl_entry_id as number | null) ?? null;
  if (!entry) return Response.json({ connected: false, leagues: [] });
  try {
    return Response.json({ connected: true, leagues: (await myLeagues(entry)).leagues });
  } catch {
    return Response.json({ error: "FPL didn't answer. Try again in a minute." }, { status: 502 });
  }
}
