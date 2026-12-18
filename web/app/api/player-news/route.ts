import { createSupabaseServerClient } from "@/lib/supabase";
import { loadPlayerNews } from "@/lib/player-news";

export const runtime = "nodejs";

// GET /api/player-news?id=<fpl_id> — a player's saved news, newest first. Public, shared data only. Barely cached, so
// an alert's news is there when it's tapped (the player page itself is cached for 30 min).
export async function GET(req: Request) {
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Bad player id." }, { status: 400 });
  return Response.json(await loadPlayerNews(createSupabaseServerClient(), id), { headers: { "cache-control": "private, max-age=30" } });
}
