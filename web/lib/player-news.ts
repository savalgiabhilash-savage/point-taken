import type { SupabaseClient } from "@supabase/supabase-js";

// The saved news feed (migration 0042, worker newsfeed.py): every injury, return and article, kept for good.
// Read by the News tab (/news), the "i" panel and the player page. Empty until the migration is applied.

export type NewsEvent = {
  id: number;
  player_id: number;
  gw: number | null;
  kind: "flag" | "return" | "article";
  status: string | null;
  title: string;
  detail: string | null; // FPL's own note; for an article, its headline
  sentiment: string | null;
  source: string;
  url: string | null;
  at: string;
  xp_gw: number | null; // his projection for this GW, before and after the event
  xp_before: number | null;
  xp_after: number | null;
};
export type FeedItem = NewsEvent & {
  name: string;
  team: string;
  reason?: string; // why it's in this user's feed
  sent?: boolean; // went out as a notification
  unseen?: boolean;
};
export type PlayerNewsData = { gw: number | null; items: NewsEvent[] };

export const NEWS_COLS = "id, player_id, gw, kind, status, title, detail, sentiment, source, url, at, xp_gw, xp_before, xp_after";
const WITH_PLAYER = `${NEWS_COLS}, player:players(web_name, team:teams(short_name))`;

/** The gameweek whose news counts as "this gameweek": the next deadline's. */
export async function currentGw(sb: SupabaseClient): Promise<number | null> {
  const { data } = await sb.from("gw_deadlines").select("gw").gt("deadline", new Date().toISOString()).order("deadline").limit(1);
  return (data?.[0]?.gw as number | undefined) ?? null;
}

export async function loadPlayerNews(sb: SupabaseClient, playerId: number): Promise<PlayerNewsData> {
  const [gw, { data }] = await Promise.all([
    currentGw(sb),
    sb.from("player_news").select(NEWS_COLS).eq("player_id", playerId).order("at", { ascending: false }).limit(20),
  ]);
  return { gw, items: (data ?? []) as NewsEvent[] };
}

type Joined = NewsEvent & { player: { web_name: string; team: { short_name: string } | null } | null };
const flat = ({ player, ...n }: Joined): FeedItem => ({ ...n, name: player?.web_name ?? "", team: player?.team?.short_name ?? "" });

/** Everyone's news, newest first. */
export async function loadAllNews(sb: SupabaseClient): Promise<FeedItem[]> {
  const { data } = await sb.from("player_news").select(WITH_PLAYER).order("at", { ascending: false }).limit(200);
  return ((data ?? []) as unknown as Joined[]).map(flat);
}

/** One user's news (row level security returns only theirs), newest first, grouped by the GW it reached them. */
export async function loadMyNews(sb: SupabaseClient): Promise<FeedItem[]> {
  const { data } = await sb
    .from("user_news")
    .select(`gw, reason, sent, seen_at, news:player_news(${WITH_PLAYER})`)
    .order("created_at", { ascending: false })
    .limit(300);
  const rows = (data ?? []) as unknown as { gw: number | null; reason: string; sent: boolean; seen_at: string | null; news: Joined | null }[];
  return rows
    .flatMap((r) => (r.news ? [{ ...flat(r.news), gw: r.gw, reason: r.reason, sent: r.sent, unseen: !r.seen_at }] : []))
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** His status now first when he's flagged (FPL's own word outranks articles), then this GW's news, then older.
 *  A return after an injury is simply the newest item, so it replaces the old flag at the top. */
export function splitNews({ gw, items }: PlayerNewsData): { now: NewsEvent[]; older: NewsEvent[] } {
  const status = items.find((n) => n.kind !== "article");
  const pinned = status && (status.kind === "flag" || status.gw === gw) ? status : null;
  const rest = items.filter((n) => n !== pinned);
  return { now: [...(pinned ? [pinned] : []), ...rest.filter((n) => n.gw === gw)], older: rest.filter((n) => n.gw !== gw) };
}
