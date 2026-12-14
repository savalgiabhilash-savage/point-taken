import { createSupabaseServerClient, MODEL_VERSION } from "@/lib/supabase";
import { DEFAULT_DIALS, LAB_COLS, PRESETS, cleanDials, labContext, labXp, toLabRow, unflatten } from "@/lib/model-lab";

// Landing "Build your own model" demo: this gameweek's real projections re-ranked by a few of the Lab's starting
// models (lib/model-lab.ts, the same formula the Lab and the worker use). Computed on the server; the page only
// switches between the precomputed lists.
export type DemoPlayer = { id: number; name: string; club: string; pos: string; xp: number; ptRank: number };
export type DemoModel = { id: string; name: string; blurb: string; top: DemoPlayer[] };
export type ModelDemo = { gw: number; models: DemoModel[] };

const SHOW = ["pt", "form", "fixtures", "differential", "bookies", "ceiling"];
const TOP = 8;

export async function loadModelDemo(): Promise<ModelDemo | null> {
  try {
    const sb = createSupabaseServerClient();
    const { data: first } = await sb.from("projections").select("gw").eq("model_version", MODEL_VERSION).order("gw").limit(1);
    const gw = first?.[0]?.gw as number | undefined;
    if (!gw) return null;
    const [proj, pl, teams] = await Promise.all([
      sb.from("projections").select(LAB_COLS).eq("model_version", MODEL_VERSION).eq("gw", gw).limit(1500), // every player, so position averages match the Lab
      sb.from("players").select("fpl_id, web_name, position, team_id, now_cost, form, ict_index, status"),
      sb.from("teams").select("fpl_id, short_name"),
    ]);
    const players = new Map((pl.data ?? []).map((p) => [p.fpl_id as number, p]));
    const short = new Map((teams.data ?? []).map((t) => [t.fpl_id as number, t.short_name as string]));
    const rows = ((proj.data ?? []) as unknown as Record<string, unknown>[]).flatMap((r) => {
      const p = players.get(r.player_id as number);
      if (!p || p.status === "u") return [];
      return [{ ...toLabRow({ ...unflatten(r), gw }, p), name: p.web_name as string, club: short.get(p.team_id as number) ?? "" }];
    });
    if (rows.length < TOP) return null;
    const ctx = labContext(rows);
    const ptRank = new Map([...rows].sort((a, b) => b.x.total - a.x.total).map((r, i) => [r.id, i + 1]));
    const models = SHOW.map((id) => {
      const p = PRESETS.find((x) => x.id === id)!;
      const dials = cleanDials({ ...DEFAULT_DIALS, ...p.dials });
      const top = rows
        .map((r) => ({ id: r.id, name: r.name, club: r.club, pos: r.pos, xp: Number(labXp(r, dials, ctx).xp.toFixed(1)), ptRank: ptRank.get(r.id) ?? 999 }))
        .sort((a, b) => b.xp - a.xp)
        .slice(0, TOP);
      return { id, name: p.name, blurb: p.blurb, top };
    });
    return { gw, models };
  } catch {
    return null;
  }
}
