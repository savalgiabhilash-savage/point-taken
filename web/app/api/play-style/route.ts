import { createServerSupabase } from "@/lib/supabase/server";
import { triggerReoptimize } from "@/lib/reoptimize";
import { asDials, asGoals, asLeagues, asNeeds, asRisk, presetDials, riskOf, savedCustom, styleOf, type Dials, type Risk } from "@/lib/play-style";

export const runtime = "nodejs";

// Save the user's play style: dials (quiz or Settings, migration 0034) or a Safe / Balanced / Bold preset (the
// Optimizer switch), and/or the goals (style_dials.goals; profiles.goal keeps the first); needs = the interview's page answers (style_dials.needs); quiz = mark the quiz done. risk "custom" goes back to the user's own mix, which
// is kept in style_dials.custom whenever a preset replaces it. leagues = the mini-leagues to win, kept in
// style_dials.leagues and shown on Rivals while mini_league is one of the goals. profiles.risk keeps the nearest preset. A
// style change re-runs the optimizer for this user at their saved horizon, so the plan follows it in a minute or two.
export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { risk?: string; dials?: unknown; goals?: unknown; quiz?: boolean; leagues?: unknown; needs?: unknown };
  const patch: Record<string, unknown> = { id: auth.user.id, updated_at: new Date().toISOString() };
  const preset = (["safe", "balanced", "bold"] as const).find((r) => r === body.risk) as Risk | undefined;
  const { data: before, error: readError } = await sb.from("profiles").select("risk, goal, style_dials").eq("id", auth.user.id).maybeSingle();
  // Without the saved mix in hand a preset would overwrite it, so don't save on a failed read.
  if (readError) return Response.json({ error: "Couldn't read your play style. Please try again." }, { status: 503 });
  const kept = savedCustom(before?.style_dials, asRisk(before?.risk));
  if (body.risk === "custom" && !kept) return Response.json({ error: "Set up your own mix in Settings first." }, { status: 400 });
  const dials: Dials | undefined = body.dials ? asDials(body.dials, "balanced")
    : body.risk === "custom" ? kept! : preset ? presetDials(preset) : undefined;
  const was = asDials(before?.style_dials, asRisk(before?.risk));
  const leagues = asLeagues(body.leagues === undefined ? before?.style_dials : body.leagues);
  const goals = asGoals(before?.goal, Array.isArray(body.goals) ? { goals: body.goals } : before?.style_dials);
  const needs = asNeeds(body.needs === undefined ? before?.style_dials : { needs: body.needs });
  if (dials || body.leagues !== undefined || body.goals !== undefined || body.needs !== undefined) {
    const d = dials ?? was;
    const custom = styleOf(d) === "custom" ? d : kept;
    patch.style_dials = { ...d, ...(custom ? { custom } : {}), ...(leagues.length ? { leagues } : {}), ...(needs.length ? { needs } : {}), goals };
    patch.risk = riskOf(d);
  }
  if (body.goals !== undefined) patch.goal = goals[0] ?? null;
  if (body.quiz) patch.quiz_done_at = new Date().toISOString();

  const { error } = await sb.from("profiles").upsert(patch, { onConflict: "id" });
  if (error) {
    const missing = /column|schema cache/i.test(error.message);
    return Response.json(
      { error: missing ? "Play styles need database migration 0034 first." : "Couldn't save your play style." },
      { status: 500 },
    );
  }
  let replanning = false;
  if (dials && JSON.stringify(dials) !== JSON.stringify(was)) {
    replanning = (await triggerReoptimize({ userId: auth.user.id })).ok;
  }
  return Response.json({ saved: true, replanning });
}
