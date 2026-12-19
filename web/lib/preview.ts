import { createSupabaseServerClient } from "@/lib/supabase";

// Weekly GW preview (worker preview.py, table gw_previews, migration 0026): written by Claude from our numbers and
// checked against them before it's stored.
export type Card = { id?: number; name: string; team: string; pos: string; opponent: string; projected: number; price: string; owned: string };
export type Flagged = { id?: number; name: string; team: string; owned: string; chance_of_playing: string | null; news: string };
export type SectionKey = "captains" | "transfers" | "differentials" | "fixtures" | "injuries";
// Since 2026-12-12b each section is a takeaway + short bullets (the page draws the charts from `facts`);
// heading/body is the first format, still rendered if met.
export type Section = { key?: SectionKey; takeaway?: string; bullets?: string[]; heading?: string; body?: string };
export type Preview = {
  gw: number; title: string; intro: string; sections: Section[];
  facts: {
    captains?: Card[]; differentials?: Card[]; best_by_position?: Record<string, Card[]>; fixtures?: string[];
    double_gameweek_teams?: string[]; blank_teams?: string[]; flagged_owned_players?: Flagged[];
  };
  model: string; created_at: string;
};

export async function previewGws(): Promise<number[]> {
  const { data, error } = await createSupabaseServerClient().from("gw_previews").select("gw").order("gw", { ascending: false });
  return error ? [] : (data ?? []).map((r) => r.gw as number);
}

export async function loadPreview(gw: number): Promise<Preview | null> {
  const sb = createSupabaseServerClient();
  const [{ data, error }, { data: players }] = await Promise.all([
    sb.from("gw_previews").select("*").eq("gw", gw).maybeSingle(),
    sb.from("players").select("fpl_id, web_name, team:teams(short_name, name)").limit(1000),
  ]);
  const p = error ? null : (data as Preview | null);
  if (!p) return null;
  // The facts pack stores names only: add each player's id (name + club) so the page can link to him.
  const ids = new Map<string, number>();
  for (const x of (players ?? []) as unknown as { fpl_id: number; web_name: string; team: { short_name: string; name: string } | null }[])
    for (const t of [x.team?.short_name, x.team?.name]) ids.set(`${x.web_name}|${t}`, x.fpl_id);
  const f = p.facts;
  for (const c of [...(f.captains ?? []), ...(f.differentials ?? []), ...Object.values(f.best_by_position ?? {}).flat(), ...(f.flagged_owned_players ?? [])]) c.id = ids.get(`${c.name}|${c.team}`);
  return p;
}
