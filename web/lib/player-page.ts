import { createSupabaseServerClient, MODEL_VERSION } from "@/lib/supabase";
import { loadCompare, type ComparePlayer } from "@/lib/compare";
import { buildInsight, type Insight, type OutcomeRange } from "@/lib/insight";

// Public player pages (/player/<id>-<name>): everything the app knows about one player on one page, for
// search and sharing. Same numbers as Players, Compare and the "i" pop-up (no new model).

export { slugify, playerHref, idFromSlug } from "@/lib/player-slug";

export type GwRow = {
  gw: number;
  opp: string; // "ARS (H)"; blank weeks show "—", doubles "ARS (H), CHE (A)"
  fdr: number | null;
  xp: number;
  parts: { label: string; value: number }[];
  range: OutcomeRange | null; // simulated spread (worker outcomes.py); null before the first simulated run
};
export type NewsItem = { summary: string | null; sentiment: string | null; url: string | null; source: string | null; at: string | null };
export type PlayerPage = {
  id: number;
  name: string;
  fullName: string;
  teamName: string;
  card: ComparePlayer | null; // null when he has no projections (e.g. left the league)
  posRank: number | null; // rank in his position by next-5 xPts
  posCount: number;
  rows: GwRow[];
  insight: Insight | null;
  news: NewsItem[];
  fplNews: string | null; // FPL's own injury/suspension note
  season: { points: number; minutes: number; form: number; price: number; own: number };
};

const PARTS: [string, string][] = [
  ["x_appearance_pts", "Appearance"], ["x_goals_pts", "Goals"], ["x_assist_pts", "Assists"], ["x_cs_pts", "Clean sheet"],
  ["x_bonus_pts", "Bonus"], ["x_defcon_pts", "DefCon"], ["x_saves_pts", "Saves"], ["x_deductions_pts", "Deductions"],
];

export async function loadPlayerPage(id: number): Promise<PlayerPage | null> {
  const sb = createSupabaseServerClient();
  const { data: p } = await sb
    .from("players")
    .select("fpl_id, web_name, full_name, position, now_cost, selected_by_percent, total_points, minutes, form, news, team_id, team:teams(name, short_name)")
    .eq("fpl_id", id)
    .maybeSingle();
  if (!p) return null;

  const [{ players }, insight, { data: newsRows }] = await Promise.all([
    loadCompare(),
    buildInsight(id),
    sb.from("news_sentiment").select("summary, sentiment, url, source, published_at").eq("player_id", id).order("published_at", { ascending: false }).limit(3),
  ]);
  const card = players.find((x) => x.id === id) ?? null;
  const samePos = players.filter((x) => x.pos === p.position);
  const posRank = card ? samePos.findIndex((x) => x.id === id) + 1 : null;

  // Per-GW projections with their parts, over the same 5 GWs as the card.
  let rows: GwRow[] = [];
  if (card) {
    const gws = [...new Set(card.fixtures.map((f) => f.gw))];
    const first = Math.min(...(gws.length ? gws : [0]));
    const { data: proj } = await sb
      .from("projections")
      .select(`gw, x_pts, range:components->range, ${PARTS.map(([c]) => c).join(", ")}`)
      .eq("model_version", MODEL_VERSION)
      .eq("player_id", id)
      .gte("gw", first)
      .lt("gw", first + 5)
      .order("gw");
    rows = ((proj ?? []) as unknown as (Record<string, number | null> & { range: OutcomeRange | null })[]).map((r) => {
      const gw = r.gw as number;
      const fx = card.fixtures.filter((f) => f.gw === gw);
      const all = PARTS.map(([c, label]) => ({ label, value: Number(r[c] ?? 0) }));
      // The crowd signal (ownership + transfers) isn't a stored column: it's what x_pts adds beyond the parts.
      all.push({ label: "Crowd signal", value: Number(r.x_pts ?? 0) - all.reduce((t, x) => t + x.value, 0) });
      const parts = all.filter((x) => Math.abs(x.value) >= 0.05);
      const fdrs = fx.map((f) => f.fdr).filter((x): x is number => x != null);
      return {
        gw,
        opp: fx.length ? fx.map((f) => f.opp).join(", ") : "—",
        fdr: fdrs.length ? fdrs.reduce((s, x) => s + x, 0) / fdrs.length : null,
        xp: Number(r.x_pts ?? 0),
        parts,
        range: r.range ?? null,
      };
    });
  }

  const team = (Array.isArray(p.team) ? p.team[0] : p.team) as { name: string; short_name: string } | null;
  return {
    id,
    name: p.web_name as string,
    fullName: (p.full_name as string | null) ?? (p.web_name as string),
    teamName: team?.name ?? "",
    card,
    posRank,
    posCount: samePos.length,
    rows,
    insight,
    news: (newsRows ?? []).map((n) => ({ summary: n.summary as string | null, sentiment: n.sentiment as string | null, url: n.url as string | null, source: n.source as string | null, at: n.published_at as string | null })),
    fplNews: (p.news as string | null) || null,
    season: {
      points: Number(p.total_points ?? 0),
      minutes: Number(p.minutes ?? 0),
      form: Number(p.form ?? 0),
      price: Number(p.now_cost ?? 0) / 10,
      own: Number(p.selected_by_percent ?? 0),
    },
  };
}

/** Players worth a sitemap entry: anyone who has played or is projected (skips long-gone squad fillers). */
export async function sitemapPlayers(): Promise<{ id: number; name: string }[]> {
  const sb = createSupabaseServerClient();
  const { data } = await sb.from("players").select("fpl_id, web_name, minutes, status").neq("status", "u");
  return (data ?? []).filter((p) => Number(p.minutes ?? 0) > 0).map((p) => ({ id: p.fpl_id as number, name: p.web_name as string }));
}
