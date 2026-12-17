import { createServerSupabase } from "@/lib/supabase/server";
import { triggerReoptimize } from "@/lib/reoptimize";
import { proAccess } from "@/lib/billing";

export const runtime = "nodejs";

// Save the chip the user has already activated in FPL for the next deadline (profiles.active_chip /
// active_chip_gw, migration 0039) and re-plan. FPL's public API only shows a chip after the deadline, so the user
// tells us; the worker (optimize.py _played_chip) fixes it in that GW. chip null clears it.
const CHIPS = ["wildcard", "freehit", "bboost", "3xc"];

export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (!(await proAccess(sb)).access) return Response.json({ error: "Chip planning is part of Pro.", upgrade: true }, { status: 402 });

  const body = (await req.json().catch(() => ({}))) as { chip?: unknown };
  const chip = typeof body.chip === "string" && CHIPS.includes(body.chip) ? body.chip : null;

  const [{ data: next }, { data: st }] = await Promise.all([
    sb.from("gw_deadlines").select("gw").gt("deadline", new Date().toISOString()).order("deadline").limit(1),
    sb.from("user_team_state").select("chips_available").eq("user_id", auth.user.id).order("gw", { ascending: false }).limit(1),
  ]);
  const gw = (next?.[0]?.gw as number | undefined) ?? null;
  if (chip && gw == null) return Response.json({ error: "No upcoming deadline." }, { status: 400 });
  const avail = st?.[0]?.chips_available as string[] | null | undefined;
  if (chip && avail && !avail.includes(chip)) return Response.json({ error: "You've already used that chip." }, { status: 400 });

  const { error } = await sb.from("profiles").upsert(
    { id: auth.user.id, active_chip: chip, active_chip_gw: chip ? gw : null, updated_at: new Date().toISOString() },
    { onConflict: "id" },
  );
  if (error) {
    const missing = /column|schema cache/i.test(error.message);
    return Response.json({ error: missing ? "This needs database migration 0039 first." : "Couldn't save." }, { status: 500 });
  }
  const replanning = (await triggerReoptimize({ userId: auth.user.id })).ok;
  return Response.json({ saved: true, replanning, chip, gw });
}
