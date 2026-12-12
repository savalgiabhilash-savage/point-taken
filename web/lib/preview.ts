import { createSupabaseServerClient } from "@/lib/supabase";

// Weekly GW preview (worker preview.py, table gw_previews, migration 0026): written by Claude from our numbers and
// checked against them before it's stored.
export type Card = { name: string; team: string; pos: string; opponent: string; projected: number; price: string; owned: string };
export type Preview = {
  gw: number; title: string; intro: string; sections: { heading: string; body: string }[];
  facts: { captains?: Card[]; differentials?: Card[] }; model: string; created_at: string;
};

export async function previewGws(): Promise<number[]> {
  const { data, error } = await createSupabaseServerClient().from("gw_previews").select("gw").order("gw", { ascending: false });
  return error ? [] : (data ?? []).map((r) => r.gw as number);
}

export async function loadPreview(gw: number): Promise<Preview | null> {
  const { data, error } = await createSupabaseServerClient().from("gw_previews").select("*").eq("gw", gw).maybeSingle();
  return error ? null : ((data as Preview | null) ?? null);
}
