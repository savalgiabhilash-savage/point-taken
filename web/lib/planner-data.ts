import type { SupabaseClient } from "@supabase/supabase-js";
import { effectiveState } from "@/lib/my-state";
import { MODEL_VERSION } from "@/lib/supabase";
import { opponentLabels } from "@/lib/fixtures";
import type { PlanData, PPlayer, Pos } from "@/lib/planner";

// Server side of the Planner / Optimizer plan views: every player's projected points for the next PLAN_GWS
// gameweeks, each club's opponents per GW, and the user's real starting point (squad, bank, free transfers,
// chips, selling prices from the latest optimizer run).
export const PLAN_GWS = 8;

type Confirmed = { in: { fpl_id: number }[]; out: { fpl_id: number }[]; bank?: number | null; ft?: number | null } | null | undefined;

export async function loadPlanData(sb: SupabaseClient, userId: string, sell: Record<string, number> = {}, confirmed?: Confirmed, weeks: number = PLAN_GWS): Promise<PlanData | null> {
  const [{ data: first }, { data: st }, { data: rows }] = await Promise.all([
    sb.from("projections").select("gw").eq("model_version", MODEL_VERSION).order("gw").limit(1),
    sb.from("user_team_state").select("picks, bank, free_transfers, chips_available").eq("user_id", userId).order("gw", { ascending: false }).limit(1),
    sb.from("players").select("fpl_id, web_name, position, now_cost, status, selected_by_percent, team:teams(short_name)").range(0, 1499),
  ]);
  const g0 = first?.[0]?.gw as number | undefined;
  const team = st?.[0];
  if (g0 == null || !team?.picks) return null;
  const gws = Array.from({ length: weeks }, (_, i) => g0 + i).filter((g) => g <= 38);

  // Projections: ~800 players x 8 GWs; PostgREST returns at most 1000 rows a call, so page through.
  const xp = new Map<number, number[]>();
  for (let from = 0; ; from += 1000) {
    const { data } = await sb
      .from("projections")
      .select("player_id, gw, x_pts")
      .eq("model_version", MODEL_VERSION)
      .in("gw", gws)
      .order("player_id")
      .order("gw")
      .range(from, from + 999);
    for (const r of data ?? []) {
      const a = xp.get(r.player_id as number) ?? gws.map(() => 0);
      a[gws.indexOf(r.gw as number)] = Math.round(Number(r.x_pts ?? 0) * 100) / 100;
      xp.set(r.player_id as number, a);
    }
    if (!data || data.length < 1000) break;
  }

  const players: PPlayer[] = (rows ?? [])
    .filter((p) => p.position)
    .map((p) => ({
      id: p.fpl_id as number,
      name: p.web_name as string,
      team: (p.team as { short_name?: string } | null)?.short_name ?? "?",
      pos: p.position as Pos,
      price: (p.now_cost as number) ?? 0,
      status: (p.status as string) ?? "a",
      own: Number(p.selected_by_percent ?? 0),
      xp: xp.get(p.fpl_id as number) ?? gws.map(() => 0),
    }));

  // Transfers the user said they've made in FPL this GW (worker optimize._confirmed, saved on the plan): start from the
  // squad after them, with the bank (sold at selling price, bought at today's price) and free transfers they used.
  const price = new Map(players.map((p) => [p.id, p.price]));
  const eff = effectiveState(
    { squad: (team.picks as { element: number }[]).map((p) => p.element), bank: (team.bank as number | null) ?? 0, ft: (team.free_transfers as number | null) ?? 1 },
    confirmed, sell, (id) => price.get(id),
  );
  const squad = eff.squad;
  const bank = eff.bank ?? 0;
  const ft = eff.ft ?? 1;

  return {
    gws,
    players,
    opp: await opponentLabels(sb, gws),
    start: {
      squad,
      bank,
      ft,
      chips: (team.chips_available as string[] | null) ?? [],
      sell,
    },
  };
}
