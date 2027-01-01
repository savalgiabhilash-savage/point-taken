import type { SupabaseClient } from "@supabase/supabase-js";

// Predicted line-ups for one GW (worker/fpl_worker/lineups.py → predicted_lineups): who is named in his club's
// predicted XI. Read a day before the deadline (news.yml --early) and again in the pre-deadline run. A player with
// no row means his club's line-up hasn't been read yet ("not out yet", never shown as safe).

export type LineupMark = { named: boolean; source: string | null; url: string | null };
export type Lineups = { gw: number; byId: Map<number, LineupMark>; checkedAt: string | null; any: boolean };

export async function loadLineups(sb: SupabaseClient, gw: number | null, ids: number[]): Promise<Lineups | null> {
  if (gw == null || !ids.length) return null;
  const [{ data }, { data: anyRow }] = await Promise.all([
    sb.from("predicted_lineups").select("player_id, predicted, source, url, published_at").eq("gw", gw).in("player_id", ids),
    sb.from("predicted_lineups").select("gw").eq("gw", gw).limit(1),
  ]);
  const byId = new Map<number, LineupMark>();
  let checkedAt: string | null = null;
  for (const r of data ?? []) {
    byId.set(r.player_id as number, { named: !!r.predicted, source: (r.source as string | null) ?? null, url: (r.url as string | null) ?? null });
    const at = r.published_at as string | null;
    if (at && (!checkedAt || at > checkedAt)) checkedAt = at;
  }
  return { gw, byId, checkedAt, any: !!anyRow?.length };
}

/** The shirt marker's text for a player left out of his predicted XI; null when named or not out yet. */
export function lineupOut(l: Lineups | null, id: number): string | null {
  const m = l?.byId.get(id);
  return m && !m.named ? `Not in predicted line-ups for GW${l!.gw}${m.source ? ` (${m.source})` : ""}` : null;
}
