import { createServerSupabase } from "@/lib/supabase/server";
import { effectiveState, type Done } from "@/lib/my-state";

/** The signed-in user's current squad (FPL player ids), to highlight on public pages; empty when signed out. */
export async function mySquadIds(): Promise<Set<number>> {
  try {
    const sb = await createServerSupabase();
    const { data: auth } = await sb.auth.getUser();
    if (!auth.user) return new Set();
    const [{ data }, { data: runs }] = await Promise.all([
      sb.from("user_team_state").select("picks").eq("user_id", auth.user.id).order("gw", { ascending: false }).limit(1),
      sb.from("optimizer_runs").select("confirmed:transfers->confirmed").eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(1),
    ]);
    // After any moves done in FPL (lib/my-state.ts).
    const raw = ((data?.[0]?.picks ?? []) as { element: number }[]).map((p) => p.element);
    return new Set(effectiveState({ squad: raw, bank: null, ft: null }, runs?.[0]?.confirmed as Done).squad);
  } catch {
    return new Set();
  }
}
