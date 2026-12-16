import { createServerSupabase } from "@/lib/supabase/server";
import { triggerReoptimize } from "@/lib/reoptimize";
import { asDials, asGoal, presetDials, riskOf, type Dials, type Risk } from "@/lib/play-style";

export const runtime = "nodejs";

// Save the user's play style: dials (quiz or Settings, migration 0034) or a Safe / Balanced / Bold preset (the
// Optimizer switch), and/or the goal; quiz = mark the quiz done. profiles.risk keeps the nearest preset. A style
// change re-runs the optimizer for this user at their saved horizon, so the plan follows it in a minute or two.
export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { risk?: string; dials?: unknown; goal?: string | null; quiz?: boolean };
  const patch: Record<string, unknown> = { id: auth.user.id, updated_at: new Date().toISOString() };
  const preset = (["safe", "balanced", "bold"] as const).find((r) => r === body.risk) as Risk | undefined;
  const dials: Dials | undefined = body.dials ? asDials(body.dials, "balanced") : preset ? presetDials(preset) : undefined;
  if (dials) {
    patch.style_dials = dials;
    patch.risk = riskOf(dials);
  }
  if (body.goal !== undefined) patch.goal = asGoal(body.goal);
  if (body.quiz) patch.quiz_done_at = new Date().toISOString();

  const { data: before } = await sb.from("profiles").select("risk, style_dials").eq("id", auth.user.id).maybeSingle();
  const { error } = await sb.from("profiles").upsert(patch, { onConflict: "id" });
  if (error) {
    const missing = /column|schema cache/i.test(error.message);
    return Response.json(
      { error: missing ? "Play styles need database migration 0034 first." : "Couldn't save your play style." },
      { status: 500 },
    );
  }
  let replanning = false;
  const was = asDials(before?.style_dials, ((before?.risk as Risk | undefined) ?? "balanced"));
  if (dials && JSON.stringify(dials) !== JSON.stringify(was)) {
    replanning = (await triggerReoptimize({ userId: auth.user.id })).ok;
  }
  return Response.json({ saved: true, replanning });
}
