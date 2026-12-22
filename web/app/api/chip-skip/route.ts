import { createServerSupabase } from "@/lib/supabase/server";
import { triggerReoptimize } from "@/lib/reoptimize";
import { proAccess } from "@/lib/billing";

export const runtime = "nodejs";

// "Not this week" for the chip the plan plays at the next deadline: kept in user_metadata.chip_skip as { gw, chip }
// and re-planned. The worker (optimize.py _skipped_chip) keeps that chip out of this GW only; later weeks stay open.
// chip null = undo. A skip for an earlier GW is ignored, so nothing needs clearing after the deadline.
const CHIPS = ["wildcard", "freehit", "bboost", "3xc"];

export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (!(await proAccess(sb)).access) return Response.json({ error: "Chip planning is part of Pro.", upgrade: true }, { status: 402 });

  const body = (await req.json().catch(() => ({}))) as { chip?: unknown };
  const chip = typeof body.chip === "string" && CHIPS.includes(body.chip) ? body.chip : null;
  const { data: next } = await sb.from("gw_deadlines").select("gw").gt("deadline", new Date().toISOString()).order("deadline").limit(1);
  const gw = (next?.[0]?.gw as number | undefined) ?? null;
  if (chip && gw == null) return Response.json({ error: "No upcoming deadline." }, { status: 400 });

  const { error } = await sb.auth.updateUser({ data: { chip_skip: chip ? { gw, chip } : null } });
  if (error) return Response.json({ error: "Couldn't save." }, { status: 500 });
  const replanning = (await triggerReoptimize({ userId: auth.user.id })).ok;
  return Response.json({ saved: true, replanning, chip, gw });
}
