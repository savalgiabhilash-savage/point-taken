import type { SupabaseClient } from "@supabase/supabase-js";
import { effectiveState, type Done } from "@/lib/my-state";
import { MODEL_VERSION } from "@/lib/supabase";

// "Should he be in your team?" on the player page, answered for the signed-in user's own squad:
// 1. In the squad: does the plan keep him, or sell him (and when)?
// 2. Not in the squad: does the plan buy him? If not, the best like-for-like swap from the squad:
//    projected points over the next 5 GWs (same window as Compare), budget (bank + the player out's price) and
//    the 3-per-club rule. Prices are current prices: FPL's selling price can be up to £0.1m+ lower after a rise.

export const BUY_HORIZON = 5;

type Move = { fpl_id: number; web_name: string };
type Step = { gw: number; in?: Move[]; out?: Move[] };

export type BuyVerdict =
  | { kind: "signed_out" }
  | { kind: "no_team" }
  | { kind: "owned"; sellGw: number | null; sellFor: string | null; xp: number }
  | { kind: "planned"; gw: number; forName: string | null }
  | {
      kind: "swap";
      verdict: "yes" | "close" | "no" | "cant";
      out: { name: string; xp: number; price: number } | null; // best affordable same-position swap
      xp: number; // his points over the window
      gain: number | null; // his xp minus the player out's
      reason: string | null; // why no swap works (budget, club limit)
    };

export async function shouldBuy(sb: SupabaseClient, userId: string, playerId: number): Promise<BuyVerdict> {
  const [stateRes, runRes, firstRes] = await Promise.all([
    sb.from("user_team_state").select("picks, bank").eq("user_id", userId).order("gw", { ascending: false }).limit(1),
    sb.from("optimizer_runs").select("transfers").eq("user_id", userId).order("created_at", { ascending: false }).limit(1),
    sb.from("projections").select("gw").eq("model_version", MODEL_VERSION).order("gw").limit(1),
  ]);
  const state = stateRes.data?.[0];
  const tr = (runRes.data?.[0]?.transfers ?? {}) as { path?: Step[]; confirmed?: Done };
  // After any moves done in FPL (lib/my-state.ts), as on My Team and Transfers.
  const eff = effectiveState({ squad: ((state?.picks ?? []) as { element: number }[]).map((p) => p.element), bank: (state?.bank as number | null) ?? 0, ft: null }, tr.confirmed);
  const squad = eff.squad;
  if (!squad.length) return { kind: "no_team" };
  const bank = (eff.bank ?? 0) / 10;
  const path = tr.path ?? [];
  const nextGw = (firstRes.data?.[0]?.gw as number | undefined) ?? null;

  const ids = [...new Set([playerId, ...squad])];
  const [playersRes, projRes] = await Promise.all([
    sb.from("players").select("fpl_id, web_name, position, team_id, now_cost").in("fpl_id", ids),
    nextGw == null
      ? Promise.resolve({ data: [] as { player_id: number; x_pts: number }[] })
      : sb.from("projections").select("player_id, x_pts").eq("model_version", MODEL_VERSION)
          .in("player_id", ids).gte("gw", nextGw).lt("gw", nextGw + BUY_HORIZON),
  ]);
  const info = new Map(((playersRes.data ?? []) as { fpl_id: number; web_name: string; position: string; team_id: number; now_cost: number }[]).map((p) => [p.fpl_id, p]));
  const xp = new Map<number, number>();
  for (const r of (projRes.data ?? []) as { player_id: number; x_pts: number }[]) xp.set(r.player_id, (xp.get(r.player_id) ?? 0) + (r.x_pts ?? 0));
  const me = info.get(playerId);
  const myXp = xp.get(playerId) ?? 0;

  // 1. Already in the squad.
  if (squad.includes(playerId)) {
    const sell = path.find((s) => s.out?.some((m) => m.fpl_id === playerId));
    const sellFor = sell ? (sell.in ?? []).find((m) => info.get(m.fpl_id)?.position === me?.position)?.web_name ?? sell.in?.[0]?.web_name ?? null : null;
    return { kind: "owned", sellGw: sell?.gw ?? null, sellFor, xp: myXp };
  }
  // 2. The plan already buys him.
  const buy = path.find((s) => s.in?.some((m) => m.fpl_id === playerId));
  if (buy) return { kind: "planned", gw: buy.gw, forName: buy.out?.[0]?.web_name ?? null };

  // 3. Best like-for-like swap from the current squad.
  if (!me) return { kind: "swap", verdict: "cant", out: null, xp: myXp, gain: null, reason: "Player not found." };
  const price = me.now_cost / 10;
  const sameClub = squad.filter((id) => info.get(id)?.team_id === me.team_id);
  let best: { name: string; xp: number; price: number } | null = null;
  let reason: string | null = null;
  for (const id of squad) {
    const p = info.get(id);
    if (!p || p.position !== me.position) continue;
    const outPrice = p.now_cost / 10;
    if (bank + outPrice + 1e-9 < price) { reason ??= `Costs £${price.toFixed(1)}m: you'd need £${(price - bank - outPrice).toFixed(1)}m more than selling your ${me.position === "GK" ? "keeper" : "player"}.`; continue; }
    if (sameClub.length >= 3 && p.team_id !== me.team_id) { reason = "You already have 3 players from his club."; continue; }
    const pxp = xp.get(id) ?? 0;
    if (!best || pxp < best.xp) best = { name: p.web_name, xp: pxp, price: outPrice };
  }
  if (!best) return { kind: "swap", verdict: "cant", out: null, xp: myXp, gain: null, reason };
  const gain = myXp - best.xp;
  // A free transfer is worth roughly 1-1.5 pts in itself, so a small gain is "close", not "yes".
  const verdict = gain >= 2 ? "yes" : gain > 0 ? "close" : "no";
  return { kind: "swap", verdict, out: best, xp: myXp, gain, reason: null };
}
