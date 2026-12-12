import { createServerSupabase } from "@/lib/supabase/server";

/** The signed-in user's current squad (FPL player ids), to highlight on public pages; empty when signed out. */
export async function mySquadIds(): Promise<Set<number>> {
  try {
    const sb = await createServerSupabase();
    const { data: auth } = await sb.auth.getUser();
    if (!auth.user) return new Set();
    const { data } = await sb.from("user_team_state").select("picks").eq("user_id", auth.user.id).order("gw", { ascending: false }).limit(1);
    return new Set(((data?.[0]?.picks ?? []) as { element: number }[]).map((p) => p.element));
  } catch {
    return new Set();
  }
}
