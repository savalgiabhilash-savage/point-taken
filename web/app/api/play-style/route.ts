import { createServerSupabase } from "@/lib/supabase/server";
import { triggerReoptimize } from "@/lib/reoptimize";
import { asDials, asGoal, asLeagues, asRisk, presetDials, riskOf, savedCustom, styleOf, type Dials, type Risk } from "@/lib/play-style";

export const runtime = "nodejs";

// Save the user's play style: dials (quiz or Settings, migration 0034) or a Safe / Balanced / Bold preset (the
// Optimizer switch), and/or the goal; quiz = mark the quiz done. risk "custom" goes back to the user's own mix, which
// is kept in style_dials.custom whenever a preset replaces it. leagues = the mini-leagues to win, kept in
// style_dials.leagues and used while the goal is mini_league. profiles.risk keeps the nearest preset. A style
// or league change re-runs the optimizer for this user at their saved horizon, so the plan follows it in a minute or two.
export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { risk?: string; dials?: unknown; goal?: string | null; quiz?: boolean; leagues?: unknown };
  const patch: Record<string, unknown> = { id: auth.user.id, updated_at: new Date().toISOString() };
  const preset = (["safe", "balanced", "bold"] as const).find((r) => r === body.risk) as Risk | undefined;
  const { data: before, error: readError } = await sb.from("profiles").select("risk, style_dials, goal").eq("id", auth.user.id).maybeSingle();
  // Without the saved mix in hand a preset would overwrite it, so don't save on a failed read.
  if (readError) return Response.json({ error: "Couldn't read your play style. Please try again." }, { status: 503 });
  const kept = savedCustom(before?.style_dials, asRisk(before?.risk));
  if (body.risk === "custom" && !kept) return Response.json({ error: "Set up your own mix in Settings first." }, { status: 400 });
  const dials: Dials | undefined = body.dials ? asDials(body.dials, "balanced")
    : body.risk === "custom" ? kept! : preset ? presetDials(preset) : undefined;
  const was = asDials(before?.style_dials, asRisk(before?.risk));
  const hadLeagues = asLeagues(before?.style_dials);
  const leagues = body.leagues === undefined ? hadLeagues : asLeagues(body.leagues);
  if (dials || body.leagues !== undefined) {
    const d = dials ?? was;
    const custom = styleOf(d) === "custom" ? d : kept;
    patch.style_dials = { ...d, ...(custom ? { custom } : {}), ...(leagues.length ? { leagues } : {}) };
    patch.risk = riskOf(d);
  }
  const hadGoal = asGoal(before?.goal);
  const goal = body.goal === undefined ? hadGoal : asGoal(body.goal);
  if (body.goal !== undefined) patch.goal = goal;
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
  const target = (g: string | null, l: number[]) => (g === "mini_league" ? l.join() : "");
  if ((dials && JSON.stringify(dials) !== JSON.stringify(was)) || target(goal, leagues) !== target(hadGoal, hadLeagues)) {
    replanning = (await triggerReoptimize({ userId: auth.user.id })).ok;
  }
  return Response.json({ saved: true, replanning });
}
