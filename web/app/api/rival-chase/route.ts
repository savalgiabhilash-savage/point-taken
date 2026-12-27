import { createServerSupabase } from "@/lib/supabase/server";
import { triggerReoptimize } from "@/lib/reoptimize";

export const runtime = "nodejs";

// Chase a rival (Rivals → How to move up): the plan aims to finish above one chosen manager instead of plain expected
// points (worker chase.py). Kept in user_metadata.rival as { entry, name } until the user stops it; re-plans now.
export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { on?: unknown; entry?: unknown; name?: unknown };
  const on = body.on === true;
  const entry = Number(body.entry);
  if (on && (!Number.isInteger(entry) || entry <= 0)) return Response.json({ error: "Pick a manager." }, { status: 400 });
  const name = typeof body.name === "string" ? body.name.slice(0, 60) : null;
  const { error } = await sb.auth.updateUser({ data: { rival: on ? { entry, name } : null } });
  if (error) return Response.json({ error: "Couldn't save." }, { status: 500 });
  const replanning = (await triggerReoptimize({ userId: auth.user.id })).ok;
  return Response.json({ saved: true, replanning, on });
}
