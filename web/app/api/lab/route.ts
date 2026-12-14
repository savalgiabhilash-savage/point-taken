import { createServerSupabase } from "@/lib/supabase/server";
import { triggerReoptimize } from "@/lib/reoptimize";
import { proAccess } from "@/lib/billing";
import { cleanDecisions, cleanDials, DEFAULT_DIALS, MAX_MODELS } from "@/lib/model-lab";

export const runtime = "nodejs";

// Model Lab (Pro, migration 0031): save a model (dials + decisions), plan with it (active → the worker re-plans the
// user's team on it, optimize.py _active_model), stop using it, or delete it. Values are clamped here, so the worker
// only ever sees dials inside their ranges.
type Body = { action?: string; id?: string; name?: string; dials?: unknown; decisions?: unknown };

export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (!(await proAccess(sb)).access) return Response.json({ error: "Model Lab is part of Pro.", upgrade: true }, { status: 402 });
  const uid = auth.user.id;
  const b = (await req.json().catch(() => ({}))) as Body;
  const fail = (e: { message: string }) =>
    Response.json({ error: /relation|schema cache|does not exist/i.test(e.message) ? "Model Lab needs database migration 0031 first." : "Couldn't save." }, { status: 500 });

  if (b.action === "deactivate") {
    const { error } = await sb.from("user_models").update({ active: false }).eq("user_id", uid).eq("active", true);
    if (error) return fail(error);
    return Response.json({ ok: true, replanning: (await triggerReoptimize({ userId: uid })).ok });
  }
  if (b.action === "delete") {
    if (!b.id) return Response.json({ error: "Which model?" }, { status: 400 });
    const { data: gone, error } = await sb.from("user_models").delete().eq("user_id", uid).eq("id", b.id).select("active");
    if (error) return fail(error);
    const replanning = gone?.[0]?.active ? (await triggerReoptimize({ userId: uid })).ok : false;
    return Response.json({ ok: true, replanning });
  }
  if (b.action !== "save" && b.action !== "activate") return Response.json({ error: "Unknown action." }, { status: 400 });

  // store only the dials moved from Point Taken's values, so the saved model reads as "what I changed".
  // The My model page sends dials, the Decisions page sends decisions: a field left out keeps its saved value.
  const changed = () => Object.fromEntries(Object.entries(cleanDials(b.dials)).filter(([k, v]) => DEFAULT_DIALS[k as keyof typeof DEFAULT_DIALS] !== v));
  const row = {
    user_id: uid,
    ...(b.name !== undefined || !b.id ? { name: (b.name ?? "").trim().slice(0, 40) || "My model" } : {}),
    ...(b.dials !== undefined || !b.id ? { dials: changed() } : {}),
    ...(b.decisions !== undefined || !b.id ? { decisions: cleanDecisions(b.decisions) } : {}),
    updated_at: new Date().toISOString(),
  };

  let id = b.id;
  if (id) {
    const { error } = await sb.from("user_models").update(row).eq("user_id", uid).eq("id", id);
    if (error) return fail(error);
  } else {
    const { count, error: cErr } = await sb.from("user_models").select("id", { count: "exact", head: true }).eq("user_id", uid);
    if (cErr) return fail(cErr);
    if ((count ?? 0) >= MAX_MODELS) return Response.json({ error: `You can keep ${MAX_MODELS} models. Delete one first.` }, { status: 400 });
    const { data, error } = await sb.from("user_models").insert(row).select("id").single();
    if (error) return fail(error);
    id = data.id as string;
  }
  if (b.action === "save") return Response.json({ ok: true, id });

  // activate: one active model per user (unique partial index), then re-plan on it
  const { error: offErr } = await sb.from("user_models").update({ active: false }).eq("user_id", uid).eq("active", true).neq("id", id);
  if (offErr) return fail(offErr);
  const { error: onErr } = await sb.from("user_models").update({ active: true }).eq("user_id", uid).eq("id", id);
  if (onErr) return fail(onErr);
  return Response.json({ ok: true, id, replanning: (await triggerReoptimize({ userId: uid })).ok });
}
