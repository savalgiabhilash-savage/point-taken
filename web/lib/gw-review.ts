import { createSupabaseServerClient } from "@/lib/supabase";

// "We said / it happened": a shareable card per finished gameweek. Everything comes from the pre-deadline
// snapshot (prediction_log, gw_predictions; worker predict.py) scored against the points players actually
// scored. Nothing is re-computed after the fact, so a bad week shows as a bad week.

export type ReviewPlayer = { id: number; name: string; team: string; pos: string; predicted: number; actual: number };
export type GwReview = {
  gw: number;
  xi: { predicted: number; actual: number; players: (ReviewPlayer & { captain: boolean; start: boolean })[] } | null;
  captain: ReviewPlayer | null; // the Best XI's captain (his actual is shown doubled in the UI)
  top20: { ours: number; ceiling: number }; // average actual points: our top 20 picks vs the 20 best scorers
  hits: ReviewPlayer[]; // our top-20 picks who scored most
  misses: ReviewPlayer[]; // our top-20 picks who scored least
  missed: ReviewPlayer | null; // the week's best scorer we didn't rate (outside our top 50)
};

const TOP = 20;

export async function scoredGws(): Promise<number[]> {
  const sb = createSupabaseServerClient();
  const { data } = await sb.from("gw_predictions").select("gw").eq("variant", "capped").eq("scored", true).order("gw", { ascending: false });
  return [...new Set((data ?? []).map((r) => r.gw as number))];
}

export async function loadGwReview(gw: number): Promise<GwReview | null> {
  const sb = createSupabaseServerClient();
  const log: { player_id: number; predicted_xp: number; actual_pts: number | null; position: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await sb.from("prediction_log").select("player_id, predicted_xp, actual_pts, position")
      .eq("gw", gw).eq("scored", true).order("player_id").range(from, from + 999);
    log.push(...((data ?? []) as typeof log));
    if (!data || data.length < 1000) break;
  }
  if (!log.length) return null;

  const [{ data: xiRow }, { data: players }, { data: teams }] = await Promise.all([
    sb.from("gw_predictions").select("squad, predicted_pts, actual_pts, scored").eq("gw", gw).eq("variant", "capped").maybeSingle(),
    sb.from("players").select("fpl_id, web_name, team_id").in("fpl_id", log.map((r) => r.player_id)),
    sb.from("teams").select("fpl_id, short_name"),
  ]);
  const short = new Map((teams ?? []).map((t) => [t.fpl_id as number, t.short_name as string]));
  const info = new Map((players ?? []).map((p) => [p.fpl_id as number, { name: p.web_name as string, team: short.get(p.team_id as number) ?? "" }]));
  const actualOf = new Map(log.map((r) => [r.player_id, Number(r.actual_pts ?? 0)]));
  const rp = (r: (typeof log)[number]): ReviewPlayer => ({
    id: r.player_id, name: info.get(r.player_id)?.name ?? `#${r.player_id}`, team: info.get(r.player_id)?.team ?? "",
    pos: r.position, predicted: Number(r.predicted_xp ?? 0), actual: Number(r.actual_pts ?? 0),
  });

  const byPred = [...log].sort((a, b) => Number(b.predicted_xp) - Number(a.predicted_xp));
  const top = byPred.slice(0, TOP).map(rp);
  const ours = top.reduce((s, p) => s + p.actual, 0) / (top.length || 1);
  const best = [...log].map((r) => Number(r.actual_pts ?? 0)).sort((a, b) => b - a).slice(0, TOP);
  const ceiling = best.reduce((s, x) => s + x, 0) / (best.length || 1);
  const byActual = [...top].sort((a, b) => b.actual - a.actual);
  const ratedIds = new Set(byPred.slice(0, 50).map((r) => r.player_id));
  const star = [...log].filter((r) => !ratedIds.has(r.player_id)).sort((a, b) => Number(b.actual_pts) - Number(a.actual_pts))[0];

  type Slim = { fpl_id: number; web_name: string; position: string; team_short: string; xpn: number; is_start: boolean; is_captain: boolean };
  let xi: GwReview["xi"] = null;
  let captain: ReviewPlayer | null = null;
  if (xiRow?.scored && Array.isArray(xiRow.squad)) {
    const squad = (xiRow.squad as Slim[]).map((s) => ({
      id: s.fpl_id, name: s.web_name, team: s.team_short, pos: s.position, predicted: Number(s.xpn ?? 0),
      actual: actualOf.get(s.fpl_id) ?? 0, captain: !!s.is_captain, start: !!s.is_start,
    }));
    xi = { predicted: Number(xiRow.predicted_pts ?? 0), actual: Number(xiRow.actual_pts ?? 0), players: squad };
    const c = squad.find((s) => s.captain);
    captain = c ? { id: c.id, name: c.name, team: c.team, pos: c.pos, predicted: c.predicted, actual: c.actual } : null;
  }

  return {
    gw, xi, captain, top20: { ours, ceiling },
    hits: byActual.slice(0, 3),
    misses: byActual.slice(-3).reverse(),
    missed: star ? rp(star) : null,
  };
}
