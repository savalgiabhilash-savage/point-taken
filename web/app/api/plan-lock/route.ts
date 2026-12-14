import { createServerSupabase } from "@/lib/supabase/server";
import { triggerReoptimize } from "@/lib/reoptimize";
import { proAccess } from "@/lib/billing";

export const runtime = "nodejs";

// Save the user's locked / banned players (profiles.plan_lock / plan_ban, migration 0026) and re-plan, free like a
// play-style change. The worker (optimize.py FORCE) keeps a locked player in every GW of the plan and never holds a
// banned one; if they make a legal squad impossible it plans without them and the page says so.
const MAX_LOCK = 6;
const MAX_BAN = 15;

export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (!(await proAccess(sb)).access) return Response.json({ error: "Lock / ban is part of Pro.", upgrade: true }, { status: 402 });

  const body = (await req.json().catch(() => ({}))) as { lock?: unknown; ban?: unknown };
  const ids = (v: unknown, max: number) =>
    [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, max);
  const ban = ids(body.ban, MAX_BAN);
  const lock = ids(body.lock, MAX_LOCK).filter((id) => !ban.includes(id));

  const { error } = await sb.from("profiles").upsert(
    { id: auth.user.id, plan_lock: lock, plan_ban: ban, updated_at: new Date().toISOString() },
    { onConflict: "id" },
  );
  if (error) {
    const missing = /column|schema cache/i.test(error.message);
    return Response.json({ error: missing ? "Lock / ban needs database migration 0026 first." : "Couldn't save." }, { status: 500 });
  }
  const replanning = (await triggerReoptimize({ userId: auth.user.id })).ok;
  return Response.json({ saved: true, replanning, lock, ban });
}
