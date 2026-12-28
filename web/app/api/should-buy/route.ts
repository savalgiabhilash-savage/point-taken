import { createServerSupabase } from "@/lib/supabase/server";
import { shouldBuy } from "@/lib/should-buy";

export const runtime = "nodejs";

// GET /api/should-buy?id=<fpl_id>: the player page's "Should he be in your team?" for the signed-in user's own
// squad (lib/should-buy.ts). Signed out: { kind: "signed_out" } and the page shows the sign-up box.
export async function GET(req: Request) {
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Bad player id." }, { status: 400 });
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ kind: "signed_out" }, { headers: { "cache-control": "private, no-store" } });
  try {
    return Response.json(await shouldBuy(sb, auth.user.id, id), { headers: { "cache-control": "private, no-store" } });
  } catch {
    return Response.json({ error: "Couldn't check your team." }, { status: 500 });
  }
}
