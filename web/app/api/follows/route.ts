import { createServerSupabase } from "@/lib/supabase/server";
import { proAccess } from "@/lib/billing";
import { FREE_FOLLOWS, MAX_FOLLOWS, entryName } from "@/lib/follow";

export const runtime = "nodejs";

// Follow the experts (lib/follow.ts): POST { entry } follows an FPL team ID (checked against the FPL API first),
// DELETE { entry } unfollows it. Free accounts can follow FREE_FOLLOWS managers, Pro MAX_FOLLOWS (RLS caps it too).

const entryOf = async (req: Request) => {
  const v = Number(((await req.json().catch(() => ({}))) as { entry?: unknown }).entry);
  return Number.isInteger(v) && v > 0 && v < 1e9 ? v : null;
};

export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const entry = await entryOf(req);
  if (!entry) return Response.json({ error: "Enter an FPL team ID (the number in the team's points page address)." }, { status: 400 });

  const { count } = await sb.from("follows").select("entry_id", { count: "exact", head: true }).eq("user_id", auth.user.id);
  const limit = (await proAccess(sb)).access ? MAX_FOLLOWS : FREE_FOLLOWS;
  if ((count ?? 0) >= limit) {
    return Response.json(limit === FREE_FOLLOWS
      ? { error: `Free accounts can follow ${FREE_FOLLOWS} managers. Pro follows up to ${MAX_FOLLOWS}.`, upgrade: true }
      : { error: `You can follow up to ${MAX_FOLLOWS} managers. Unfollow one first.` }, { status: limit === FREE_FOLLOWS ? 402 : 400 });
  }
  const who = await entryName(entry);
  if (!who) return Response.json({ error: `FPL has no team ${entry}.` }, { status: 404 });
  const { error } = await sb.from("follows").upsert({ user_id: auth.user.id, entry_id: entry, manager: who.manager, team_name: who.team }, { onConflict: "user_id,entry_id", ignoreDuplicates: true }); // no UPDATE policy: re-follow is a no-op
  if (error) return Response.json({ error: "Couldn't save (database migration 0045 needed?)." }, { status: 500 });
  return Response.json({ saved: true, entry, ...who });
}

export async function DELETE(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const entry = await entryOf(req);
  if (!entry) return Response.json({ error: "Missing team ID." }, { status: 400 });
  const { error } = await sb.from("follows").delete().eq("user_id", auth.user.id).eq("entry_id", entry);
  if (error) return Response.json({ error: "Couldn't remove." }, { status: 500 });
  return Response.json({ removed: true, entry });
}
