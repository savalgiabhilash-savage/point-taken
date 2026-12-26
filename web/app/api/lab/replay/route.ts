import { createServerSupabase } from "@/lib/supabase/server";
import { triggerLabReplay } from "@/lib/reoptimize";
import { adminClient, proAccess } from "@/lib/billing";
import { isOwnerUser } from "@/lib/owner";
import { cleanDecisions } from "@/lib/model-lab";

export const runtime = "nodejs";

// Model Lab replay (Pro, migration 0032): queue a season replay of the user's planning decisions and start the
// GitHub workflow (worker lab_replay.py). One at a time per user, 3 a day (each takes a runner ~15-30 min).
const REPLAY_SEASON = "2025-26";
const PER_DAY = 3;

export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (!(await proAccess(sb)).access) return Response.json({ error: "Replays are part of Pro.", upgrade: true }, { status: 402 });
  const b = (await req.json().catch(() => ({}))) as { name?: string; model_id?: string; decisions?: unknown };
  const decisions = cleanDecisions(b.decisions);
  const horizon = decisions.horizon || 8;

  const { data: recent, error: rErr } = await sb.from("lab_replays").select("status, created_at").eq("user_id", auth.user.id)
    .gte("created_at", new Date(Date.now() - 86400000).toISOString());
  if (rErr) return Response.json({ error: /relation|schema cache/i.test(rErr.message) ? "Replays need database migration 0032 first." : "Couldn't start." }, { status: 500 });
  if ((recent ?? []).some((r) => r.status === "queued" || r.status === "running"))
    return Response.json({ error: "A replay is already running. It takes 15–30 minutes." }, { status: 429 });
  if (!isOwnerUser(auth.user) && (recent ?? []).length >= PER_DAY)
    return Response.json({ error: `You can run ${PER_DAY} replays a day. Try again tomorrow.` }, { status: 429 });

  const { data: row, error } = await sb.from("lab_replays").insert({
    user_id: auth.user.id, model_id: b.model_id || null, name: (b.name ?? "").trim().slice(0, 40) || "My decisions",
    decisions, season: REPLAY_SEASON, horizon, status: "queued",
  }).select("id").single();
  if (error) return Response.json({ error: "Couldn't start." }, { status: 500 });
  const started = await triggerLabReplay(row.id as string);
  if (!started.ok) {
    await adminClient().from("lab_replays").delete().eq("id", row.id); // users have no DELETE policy on lab_replays
    return Response.json({ error: "Couldn't start the replay right now. Try again in a minute." }, { status: 502 });
  }
  return Response.json({ ok: true, id: row.id });
}
