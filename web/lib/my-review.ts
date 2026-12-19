import type { SupabaseClient } from "@supabase/supabase-js";
import { fplBootstrap, fplGet, type Bootstrap } from "@/lib/fpl-public";
import { scoreSquad, type Ctx, type LiveEl, type Picks } from "@/lib/live";

// Your gameweek reviewed: the team you played against the app's last plan before that deadline (decision_log),
// both scored on real FPL points with auto-subs, the armband, chips and hits. Only finished gameweeks.

const CHIPS: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
const codeOf = (name: string | null) => Object.keys(CHIPS).find((k) => CHIPS[k] === name) ?? null;
const POS: Record<string, number> = { GK: 1, GKP: 1, DEF: 2, MID: 3, FWD: 4 };

type PlanPlayer = { fpl_id: number; web_name: string; position: string; is_start: boolean; is_captain: boolean; is_vice?: boolean; bench_order?: number | null };
type Named = { fpl_id: number; web_name: string };
type Run = {
  suggested_squad: PlanPlayer[];
  transfers: { in?: Named[]; out?: Named[]; hits?: number; chip_now?: string | null; path?: { chip?: string | null }[] } | null;
};
type Transfer = { event: number; element_in: number; element_out: number };

export type ReviewPlayer = { id: number; name: string; pts: number };
export type MyReview = {
  gw: number; you: number; app: number; diff: number; average: number | null;
  youHits: number; appHits: number;
  captain: { you: ReviewPlayer; app: ReviewPlayer; youBonus: number; appBonus: number };
  chip: { you: string | null; app: string | null };
  moves: { you: { in: ReviewPlayer[]; out: ReviewPlayer[] }; app: { in: ReviewPlayer[]; out: ReviewPlayer[] }; same: boolean };
  onlyYou: ReviewPlayer[]; onlyApp: ReviewPlayer[]; // squad differences, what each gave its team before the armband
  lineup: (ReviewPlayer & { you: boolean })[]; // in both squads but counted in only one team
  parts: { players: number; captain: number; lineup: number; hits: number }; // sums to diff
};

/** Scores one finished gameweek. Pure, so it can be checked against FPL's own totals. */
export function reviewGw(gw: number, run: Run, mine: Picks, live: LiveEl[], moved: Transfer[], boot: Bootstrap): MyReview | null {
  const squad = run.suggested_squad ?? [];
  if (squad.length !== 15) return null;
  const stats = new Map(live.map((e) => [e.id, e.stats]));
  const names = new Map(boot.elements.map((e) => [e.id, e.web_name]));
  const pts = (id: number) => stats.get(id)?.total_points ?? 0;
  const pl = (id: number, p = pts(id)): ReviewPlayer => ({ id, name: names.get(id) ?? "?", pts: p });

  const t = run.transfers;
  const appChip = t?.chip_now ?? t?.path?.[0]?.chip ?? null;
  const ordered = [...squad.filter((p) => p.is_start), ...squad.filter((p) => !p.is_start).sort((a, b) => (a.bench_order ?? 9) - (b.bench_order ?? 9))];
  // The bench goalkeeper only ever replaces the goalkeeper (scoreSquad), so his place in the order doesn't matter.
  const appHits = 4 * (t?.hits ?? 0);
  const plan: Picks = {
    active_chip: codeOf(appChip),
    entry_history: { points: 0, total_points: 0, event_transfers_cost: appHits, rank: null, overall_rank: null },
    picks: ordered.map((p, i) => ({
      element: p.fpl_id, position: i + 1, element_type: POS[p.position], is_captain: p.is_captain, is_vice_captain: !!p.is_vice,
      multiplier: p.is_captain ? (appChip === "Triple Captain" ? 3 : 2) : i < 11 || appChip === "Bench Boost" ? 1 : 0,
    })),
  };
  // Everyone's games are over: 0 minutes = didn't play, so one shared finished fixture is enough.
  const over = { id: 0, team_h: 0, team_a: 0, started: true, finished: true, finished_provisional: true, minutes: 90 };
  const ctx: Ctx = { live: stats, fx: new Map([[0, [over]]]), team: new Map(squad.map((p) => [p.fpl_id, 0])), xp: new Map(), rate: new Map() };
  const appMult = scoreSquad(ctx, plan).mult;
  // FPL has already applied auto-subs and the vice-captain to your picks of a finished gameweek.
  const myMult = new Map(mine.picks.map((p) => [p.element, p.multiplier]));

  const base = (m: Map<number, number>, id: number) => Math.min(1, m.get(id) ?? 0) * pts(id);
  const armband = (m: Map<number, number>) => [...m].reduce((a, [id, x]) => a + Math.max(0, x - 1) * pts(id), 0);
  const onlyYou = [...myMult.keys()].filter((id) => !appMult.has(id)).map((id) => pl(id, base(myMult, id)));
  const onlyApp = [...appMult.keys()].filter((id) => !myMult.has(id)).map((id) => pl(id, base(appMult, id)));
  const lineup = [...myMult.keys()]
    .filter((id) => appMult.has(id) && Math.min(1, myMult.get(id)!) !== Math.min(1, appMult.get(id)!))
    .map((id) => ({ ...pl(id), you: myMult.get(id)! > 0 }));
  const youHits = mine.entry_history.event_transfers_cost;
  const sum = (l: ReviewPlayer[]) => l.reduce((a, p) => a + p.pts, 0);
  const youBonus = armband(myMult), appBonus = armband(appMult);
  const parts = {
    players: sum(onlyYou) - sum(onlyApp),
    captain: youBonus - appBonus,
    lineup: lineup.reduce((a, p) => a + (p.you ? p.pts : -p.pts), 0),
    hits: appHits - youHits,
  };
  const total = (m: Map<number, number>, hits: number) => [...m].reduce((a, [id, x]) => a + x * pts(id), 0) - hits;
  const you = total(myMult, youHits), app = total(appMult, appHits);

  // Net moves: a player bought and sold again in the same week isn't a move.
  const ins = new Set<number>(), outs = new Set<number>();
  for (const m of moved) {
    if (!outs.delete(m.element_in)) ins.add(m.element_in);
    if (!ins.delete(m.element_out)) outs.add(m.element_out);
  }
  const appIn = (t?.in ?? []).map((p) => p.fpl_id), appOut = (t?.out ?? []).map((p) => p.fpl_id);
  const eq = (a: Set<number>, b: number[]) => a.size === b.length && b.every((x) => a.has(x));
  const youCap = mine.picks.find((p) => p.is_captain), appCap = squad.find((p) => p.is_captain);
  if (!youCap || !appCap) return null;
  return {
    gw, you, app, diff: you - app, average: boot.events.find((e) => e.id === gw)?.average_entry_score ?? null, youHits, appHits,
    captain: { you: pl(youCap.element), app: pl(appCap.fpl_id), youBonus, appBonus },
    chip: { you: mine.active_chip ? (CHIPS[mine.active_chip] ?? mine.active_chip) : null, app: appChip },
    moves: {
      you: { in: [...ins].map((i) => pl(i)), out: [...outs].map((i) => pl(i)) },
      app: { in: appIn.map((i) => pl(i)), out: appOut.map((i) => pl(i)) },
      same: eq(ins, appIn) && eq(outs, appOut),
    },
    onlyYou: onlyYou.sort((a, b) => b.pts - a.pts), onlyApp: onlyApp.sort((a, b) => b.pts - a.pts), lineup, parts,
  };
}

/** Every finished gameweek with both a saved plan and your picks, newest first. */
export async function myReviews(sb: SupabaseClient, userId: string, entryId: number): Promise<MyReview[]> {
  const [{ data: logs }, boot, moves] = await Promise.all([
    sb.from("decision_log").select("gw, run, updated_at").eq("user_id", userId).order("gw", { ascending: false }),
    fplBootstrap(),
    fplGet<Transfer[]>(`entry/${entryId}/transfers/`),
  ]);
  if (!boot) throw new Error("FPL didn't answer");
  // A plan saved after the deadline wouldn't be advice, so it's left out.
  const ready = (logs ?? []).filter((l) => {
    const e = boot.events.find((x) => x.id === l.gw);
    return e?.finished && Date.parse(l.updated_at as string) <= Date.parse(e.deadline_time);
  });
  const out = await Promise.all(ready.map(async (l) => {
    const gw = l.gw as number;
    const [mine, live] = await Promise.all([
      fplGet<Picks>(`entry/${entryId}/event/${gw}/picks/`, 86400),
      fplGet<{ elements: LiveEl[] }>(`event/${gw}/live/`, 86400),
    ]);
    return mine?.picks && live ? reviewGw(gw, l.run as Run, mine, live.elements, (moves ?? []).filter((m) => m.event === gw), boot) : null;
  }));
  return out.filter((r) => r != null);
}
