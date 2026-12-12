import { createSupabaseServerClient } from "@/lib/supabase";

// Weekly GW preview (worker preview.py, table gw_previews, migration 0026): written by Claude from our numbers and
// checked against them before it's stored.
export type Card = { name: string; team: string; pos: string; opponent: string; projected: number; price: string; owned: string };
export type Flagged = { name: string; team: string; owned: string; chance_of_playing: string | null; news: string };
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
  const { data, error } = await createSupabaseServerClient().from("gw_previews").select("*").eq("gw", gw).maybeSingle();
  return error ? null : ((data as Preview | null) ?? null);
}
