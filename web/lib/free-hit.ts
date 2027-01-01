import { createServerSupabase } from "@/lib/supabase/server";
import type { BestSquadPlayer } from "@/lib/supabase";

// The signed-in user's active Free Hit team, read from the saved plan (optimizer_runs), never solved again: the
// Best XI page shows exactly the team the Transfers page shows, so the two can't disagree.

export type FreeHitTeam = {
  squad: BestSquadPlayer[];
  predicted: number; // XI + captain doubled, plain xPts
  budget: number | null; // what you can spend, tenths of £m: your squad at selling prices + bank
  reasons: string[]; // what else, besides money, shapes your team (play style, bans, your own model)
};

type Run = {
  gw: number;
  suggested_squad: (BestSquadPlayer & { bench_order?: number })[] | null;
  transfers: {
    path?: { gw: number; chip?: string | null }[];
    sell?: Record<string, number>;
    based_on?: number[];
    risk?: { profile: string; used?: boolean };
    forced?: { ban?: number[]; ignored?: boolean };
    model?: string | null;
  } | null;
};

/** null unless the user is signed in, has activated a Free Hit for `gw`, and the saved plan is already made for it. */
export async function loadFreeHitTeam(gw: number): Promise<FreeHitTeam | null> {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return null;
  const uid = auth.user.id;
  const [{ data: prof }, { data: runs }, { data: team }] = await Promise.all([
    sb.from("profiles").select("active_chip, active_chip_gw").eq("id", uid).maybeSingle(),
    sb.from("optimizer_runs").select("gw, suggested_squad, transfers").eq("user_id", uid).order("created_at", { ascending: false }).limit(1),
    sb.from("user_team_state").select("bank").eq("user_id", uid).order("gw", { ascending: false }).limit(1),
  ]);
  if (prof?.active_chip !== "freehit" || prof.active_chip_gw !== gw) return null;
  return freeHitOf(runs?.[0] as Run | undefined, gw, (team?.[0]?.bank as number | null) ?? null);
}

export function freeHitOf(run: Run | undefined, gw: number, bank: number | null): FreeHitTeam | null {
  const t = run?.transfers;
  if (!run?.suggested_squad?.length || t?.path?.[0]?.gw !== gw || t.path[0].chip !== "Free Hit") return null;
  const squad = [...run.suggested_squad].sort((a, b) => (a.bench_order ?? 9) - (b.bench_order ?? 9));
  // The 15 you own at selling prices. The saved list can hold more than 15 (a player bought this GW and marked done in
  // FPL), so count only the synced squad (audit 1 Jan: 16 entries made the budget vanish).
  const own = (t.based_on ?? []).map((id) => t.sell?.[String(id)]);
  const ownSell = own.length === 15 && own.every((v) => v != null) ? (own as number[]).reduce((s, v) => s + v, 0) : null;
  const reasons: string[] = [];
  if (t.risk && t.risk.profile !== "balanced" && t.risk.used !== false) reasons.push("your play style");
  if (t.forced?.ban?.length && !t.forced.ignored) reasons.push("the players you banned");
  if (t.model) reasons.push(`your own model (${t.model})`);
  return {
    squad,
    predicted: squad.reduce((s, p) => s + (p.is_start ? p.xpn * (p.is_captain ? 2 : 1) : 0), 0),
    budget: ownSell != null && bank != null ? ownSell + bank : null,
    reasons,
  };
}

/** One line on how your Free Hit team differs from the £100m Best XI, and why. */
export function freeHitVsBest(fh: FreeHitTeam, best: BestSquadPlayer[]): string {
  const part = (squad: BestSquadPlayer[], start: boolean) => squad.filter((p) => p.is_start === start);
  const missing = (a: BestSquadPlayer[], b: BestSquadPlayer[]) => a.filter((p) => !b.some((q) => q.fpl_id === p.fpl_id)).map((p) => p.web_name);
  const xiIn = missing(part(fh.squad, true), part(best, true));
  const xiOut = missing(part(best, true), part(fh.squad, true));
  const benchDiff = missing(part(fh.squad, false), part(best, false)).length > 0;
  const cap = (s: BestSquadPlayer[]) => s.find((p) => p.is_captain);
  const sameCap = cap(fh.squad)?.fpl_id === cap(best)?.fpl_id;
  if (!xiIn.length && !benchDiff && sameCap) return "Your Free Hit team and the £100m team are the same 15.";
  const what = xiIn.length
    ? `Starting XI: yours has ${xiIn.join(", ")}; the £100m team has ${xiOut.join(", ")}.`
    : `Same starting XI${sameCap ? " and captain" : ""}${benchDiff ? "; only the bench differs" : ""}.`;
  const capLine = sameCap ? "" : ` Your captain is ${cap(fh.squad)?.web_name}, not ${cap(best)?.web_name}.`;
  const why = [
    fh.budget != null && fh.budget !== 1000 ? `you have £${(fh.budget / 10).toFixed(1)}m to spend, not £100.0m` : null,
    "players you own count at your selling price",
    fh.reasons.length ? `yours also follows ${fh.reasons.join(" and ")}` : null,
  ].filter(Boolean);
  return `${what}${capLine} Why: ${why.join("; ")}.`;
}
