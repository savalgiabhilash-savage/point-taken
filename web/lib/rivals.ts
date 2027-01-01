import type { SupabaseClient } from "@supabase/supabase-js";
import { MODEL_VERSION } from "@/lib/supabase";
import { loadCompare } from "@/lib/compare";
import { planRoute, type MyPlan, type Route } from "@/lib/rival-route";
import { bestXi, type RatedPlayer } from "@/lib/rate";

// Mini-league rival view: for one of your private classic leagues (≤ 50 managers), every rival's season,
// captain, chips left and squad, the players that decide the league (league ownership × next-GW xPts), and
// each manager's chance to win it.
//
// Chance to win (simulation, SIMS runs, fixed seed so the page doesn't flicker between loads):
//   x[i][g] = manager i's GW g points (net of hits) − the league's average that GW  (removes what the whole
//             league shares: a blank, a popular captain's haul)
//   mu[i]   = mean of x[i] × SKILL_SHRINK  (form regresses: half of a manager's edge so far is assumed to last)
//   sd[i]   = spread of x[i] (at least MIN_SD)
//   final[i] = season total + Σ over the GWs left of Normal(mu[i], sd[i])
//   chance  = share of runs where i finishes first (ties split)
// Next-GW projection per manager: rivals = the best XI and captain from the 15 they held at the last deadline; you =
// your planned team. projGwRank ranks those points, projRank the season totals with them added.
// Rivals' squads are as of the last deadline: FPL hides the next GW's picks until its deadline passes.

const FPL = "https://fantasy.premierleague.com/api";
const UA = "Mozilla/5.0 fpl-selector (personal FPL tool)";
const MAX_LEAGUE = 50;
const SIMS = 5000;
const SKILL_SHRINK = 0.5;
const MIN_SD = 4;
const CHIP_HALF_END = 19;
const ALL_CHIPS = ["wildcard", "freehit", "bboost", "3xc"] as const;
export const CHIP_LABEL: Record<string, string> = { wildcard: "WC", freehit: "FH", bboost: "BB", "3xc": "TC" };

// Three tries, 6 s each: one dropped call used to leave a manager without a history and skew the chance to win.
export async function fpl<T>(path: string, revalidate = 600): Promise<T> {
  for (let go = 1; ; go++) {
    try {
      const res = await fetch(`${FPL}/${path}`, { headers: { "User-Agent": UA, Accept: "application/json" }, next: { revalidate }, signal: AbortSignal.timeout(6000) });
      if (res.ok) return (await res.json()) as T;
      if (go === 3 || res.status === 404) throw new Error(`FPL ${path} → ${res.status}`);
    } catch (e) {
      if (go === 3 || (e instanceof Error && e.message.endsWith("404"))) throw e;
    }
    await new Promise((r) => setTimeout(r, 400 * go));
  }
}

export async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const j = i++; out[j] = await fn(items[j]); }
  }));
  return out;
}

type Entry = { current_event: number | null; leagues: { classic: { id: number; name: string; league_type: string; rank_count: number | null; entry_rank: number | null }[] } };
type Member = { entry: number; entry_name: string; player_name: string; rank: number; total: number; event_total: number };
type History = { current: { event: number; points: number; total_points: number; event_transfers_cost: number }[]; chips: { name: string; event: number }[] };
type Picks = { active_chip: string | null; picks: { element: number; multiplier: number; is_captain: boolean; position: number }[] };

export type LeagueChoice = { id: number; name: string; members: number; rank: number | null };
export type RivalRow = {
  entry: number; team: string; manager: string; me: boolean; rank: number; total: number; gap: number; beatPct: number | null; // beatPct: your chance to finish above them
  lastGw: number | null; captain: string | null; chipsLeft: string[]; chipPlayed: string | null; winPct: number | null; // null: a history is missing
  projNext: number | null; projGwRank: number | null; projRank: number | null; // next GW: points, rank that week, league rank after it
};
export type KeyPlayer = { id: number; name: string; team: string; eo: number; starts: number; caps: number; of: number; mine: number; xp: number; impact: number }; // starts / caps: how many of the `of` rivals start / captain him
export type RivalView = {
  league: LeagueChoice; gw: number; gwsLeft: number; rows: RivalRow[];
  threats: KeyPlayer[]; edges: KeyPlayer[]; swings: KeyPlayer[]; // swings: every player past ±0.3
  captains: { name: string; count: number; mine: boolean }[];
  nextGw: number; planned: boolean; route: Route | null;
};

/** Your private classic leagues small enough to analyse. */
export async function myLeagues(entryId: number): Promise<{ leagues: LeagueChoice[]; gw: number | null }> {
  const e = await fpl<Entry>(`entry/${entryId}/`, 300);
  const leagues = e.leagues.classic
    .filter((l) => l.league_type === "x" && (l.rank_count ?? Infinity) <= MAX_LEAGUE && (l.rank_count ?? 0) > 1)
    .map((l) => ({ id: l.id, name: l.name, members: l.rank_count ?? 0, rank: l.entry_rank }));
  return { leagues, gw: e.current_event };
}

function rng(seed: number) {
  // mulberry32: small, fast, seeded
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Normal CDF (Zelen & Severo approximation, error < 1e-7). */
function normCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const tail = 0.3989422804 * Math.exp(-x * x / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - tail : tail;
}

export async function rivalView(sb: SupabaseClient, entryId: number, league: LeagueChoice, gw: number, plan: MyPlan | null, targetEntry: number | null, withRoute = true): Promise<RivalView> {
  const st = await fpl<{ standings: { results: Member[] } }>(`leagues-classic/${league.id}/standings/`, 600);
  const members = st.standings.results;
  const [hist, picks] = await Promise.all([
    pool(members, 8, (m) => fpl<History>(`entry/${m.entry}/history/`, 1800).catch(() => null)),
    pool(members, 8, (m) => fpl<Picks>(`entry/${m.entry}/event/${gw}/picks/`, 1800).catch(() => null)),
  ]);

  // The 15 each manager actually holds: a Free Hit team goes back after its gameweek, so read the week before.
  const squads = await pool(members.map((m, i) => ({ m, p: picks[i] })), 8, ({ m, p }) =>
    p?.active_chip === "freehit" && gw > 1 ? fpl<Picks>(`entry/${m.entry}/event/${gw - 1}/picks/`, 1800).catch(() => p) : Promise.resolve(p));

  // Players: names and next-GW projections.
  const ids = [...new Set([...picks, ...squads].flatMap((p) => p?.picks.map((k) => k.element) ?? []).concat(plan?.squad.map((p) => p.id) ?? []))];
  const { data: first } = await sb.from("projections").select("gw").eq("model_version", MODEL_VERSION).order("gw").limit(1);
  const nextGw = (first?.[0]?.gw as number | undefined) ?? gw + 1;
  const [{ data: pl }, { data: proj }, { data: teams }] = await Promise.all([
    sb.from("players").select("fpl_id, web_name, team_id, position").in("fpl_id", ids.length ? ids : [0]),
    sb.from("projections").select("player_id, x_pts").eq("model_version", MODEL_VERSION).eq("gw", nextGw).in("player_id", ids.length ? ids : [0]),
    sb.from("teams").select("fpl_id, short_name"),
  ]);
  const short = new Map((teams ?? []).map((t) => [t.fpl_id as number, t.short_name as string]));
  const info = new Map((pl ?? []).map((p) => [p.fpl_id as number, { name: p.web_name as string, team: short.get(p.team_id as number) ?? "", pos: p.position as string }]));
  const xp = new Map((proj ?? []).map((r) => [r.player_id as number, Number(r.x_pts ?? 0)]));

  // Chance to win.
  const played = new Set(hist.flatMap((h) => h?.current.map((c) => c.event) ?? []));
  const lastPlayed = played.size ? Math.max(...played) : gw;
  const gwsLeft = Math.max(0, 38 - lastPlayed);
  const avg = new Map<number, number>();
  for (const g of played) {
    const pts = hist.flatMap((h) => h?.current.filter((c) => c.event === g).map((c) => c.points - c.event_transfers_cost) ?? []);
    avg.set(g, pts.reduce((s, x) => s + x, 0) / (pts.length || 1));
  }
  const params = members.map((m, i) => {
    const xs = (hist[i]?.current ?? []).map((c) => c.points - c.event_transfers_cost - (avg.get(c.event) ?? 0));
    const mean = xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0;
    const sd = xs.length > 1 ? Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1)) : 15;
    return { mu: mean * SKILL_SHRINK, sd: Math.max(MIN_SD, sd), total: m.total };
  });
  const known = hist.every(Boolean); // every history read, so the chances can be trusted
  const wins = new Array(members.length).fill(0);
  const rand = rng(league.id);
  const normal = () => Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand());
  for (let s = 0; s < SIMS; s++) {
    // The sum of n independent GW draws is Normal(n·mu, √n·sd).
    const fin = params.map((p) => p.total + gwsLeft * p.mu + Math.sqrt(gwsLeft) * p.sd * normal());
    const top = Math.max(...fin);
    const winners = fin.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
    for (const i of winners) wins[i] += 1 / winners.length;
  }

  const meIdx = members.findIndex((m) => m.entry === entryId);
  // Your chance to finish above manager i: the two season totals differ by a Normal with both means and spreads.
  // `extra` = points a gameweek you'd score on top of your usual.
  const beat = (i: number, extra = 0) => {
    if (meIdx < 0) return 0;
    const a = params[meIdx], b = params[i];
    const mean = a.total - b.total + gwsLeft * (a.mu + extra - b.mu), sd = Math.sqrt(gwsLeft * (a.sd ** 2 + b.sd ** 2));
    return sd > 0 ? normCdf(mean / sd) : mean > 0 ? 1 : 0;
  };
  // Next GW's points: your planned team when there is a plan for that GW, else the best XI + captain of the 15 held.
  const planned = plan?.gw === nextGw ? plan.squad : null;
  const projNext = members.map((_, i) => {
    if (i === meIdx && planned) return planned.reduce((s, p) => s + (p.start ? (xp.get(p.id) ?? 0) * (p.cap ? 2 : 1) : 0), 0);
    const held = (squads[i]?.picks ?? []).flatMap((k): RatedPlayer[] => {
      const p = info.get(k.element);
      return p ? [{ id: k.element, name: p.name, team: p.team, pos: p.pos, price: 0, xp5: xp.get(k.element) ?? 0, photo: null }] : [];
    });
    return held.length >= 11 ? Math.max(0, bestXi(held).total) : null;
  });
  const rankIn = (vs: (number | null)[], i: number) => (vs[i] == null ? null : 1 + vs.filter((v) => v != null && v > vs[i]! + 1e-9).length);
  const projTotal = members.map((m, i) => (projNext[i] == null ? null : m.total + projNext[i]!));
  const myTotal = meIdx >= 0 ? members[meIdx].total : 0;
  const half = (gw + 1) <= CHIP_HALF_END ? [1, CHIP_HALF_END] : [CHIP_HALF_END + 1, 38];
  const rows: RivalRow[] = members.map((m, i) => {
    const used = new Set((hist[i]?.chips ?? []).filter((c) => c.event >= half[0] && c.event <= half[1]).map((c) => c.name));
    const cap = picks[i]?.picks.find((k) => k.is_captain);
    // Points in GW`gw` (the column's label). Histories are cached for 30 min per manager and can be a copy from
    // before the week was scored (0 points), so trust one only when its running total matches the standings
    // (fetched in the same call as the totals shown); otherwise use the standings' own event_total for that week.
    const h = hist[i]?.current.find((c) => c.event === gw);
    const lastGw = h && h.total_points === m.total ? h.points - h.event_transfers_cost : typeof m.event_total === "number" ? m.event_total : null;
    return {
      entry: m.entry, team: m.entry_name, manager: m.player_name, me: m.entry === entryId, rank: m.rank, total: m.total,
      gap: m.total - myTotal, beatPct: !known || meIdx < 0 || i === meIdx ? null : 100 * beat(i), lastGw,
      captain: cap ? (info.get(cap.element)?.name ?? null) : null,
      chipsLeft: ALL_CHIPS.filter((c) => !used.has(c)).map((c) => CHIP_LABEL[c]),
      chipPlayed: picks[i]?.active_chip ? (CHIP_LABEL[picks[i]!.active_chip!] ?? picks[i]!.active_chip) : null,
      winPct: known ? (100 * wins[i]) / SIMS : null,
      projNext: projNext[i], projGwRank: rankIn(projNext, i), projRank: rankIn(projTotal, i),
    };
  });

  // League ownership (effective: captain counts twice, bench zero) among your rivals, vs your own multiplier.
  // Next GW has no Bench Boost or Triple Captain carried over: starters count once, the captain twice, the bench zero.
  const rivalsIdx = members.map((_, i) => i).filter((i) => i !== meIdx && squads[i]);
  const mult = (k: Picks["picks"][number]) => (k.position > 11 ? 0 : k.is_captain ? 2 : 1);
  const eo = new Map<number, number>(), starts = new Map<number, number>(), caps = new Map<number, number>();
  for (const i of rivalsIdx) for (const k of squads[i]!.picks) {
    eo.set(k.element, (eo.get(k.element) ?? 0) + mult(k));
    if (mult(k)) starts.set(k.element, (starts.get(k.element) ?? 0) + 1);
    if (mult(k) === 2) caps.set(k.element, (caps.get(k.element) ?? 0) + 1);
  }
  const n = Math.max(1, rivalsIdx.length);
  // You: your planned team for the next GW (Free Hit included) when there is one, else your last team.
  const mine = new Map(planned ? planned.map((p) => [p.id, !p.start ? 0 : p.cap ? 2 : 1])
    : (meIdx >= 0 ? squads[meIdx]?.picks ?? [] : []).map((k) => [k.element, mult(k)]));
  const all = [...new Set([...eo.keys(), ...mine.keys()])].map((id) => {
    const e = (eo.get(id) ?? 0) / n, m = mine.get(id) ?? 0, x = xp.get(id) ?? 0;
    // impact: expected points this player moves you against the average rival next GW (+ helps you, − hurts you)
    return { id, name: info.get(id)?.name ?? `#${id}`, team: info.get(id)?.team ?? "", eo: e, starts: starts.get(id) ?? 0, caps: caps.get(id) ?? 0, of: rivalsIdx.length, mine: m, xp: x, impact: (m - e) * x };
  });
  const swings = all.filter((p) => Math.abs(p.impact) > 0.3);
  const threats = swings.filter((p) => p.impact < 0).sort((a, b) => a.impact - b.impact).slice(0, 6);
  const edges = swings.filter((p) => p.impact > 0).sort((a, b) => b.impact - a.impact).slice(0, 6);

  const capCount = new Map<string, number>();
  for (const r of rows) if (r.captain) capCount.set(r.captain, (capCount.get(r.captain) ?? 0) + 1);
  const myCap = rows.find((r) => r.me)?.captain ?? null;
  const captains = [...capCount].map(([name, count]) => ({ name, count, mine: name === myCap })).sort((a, b) => b.count - a.count);

  // How to move up: against the manager you picked, else the one directly above (or the closest chaser when you lead).
  let route: Route | null = null;
  const picked = members.findIndex((m) => m.entry === targetEntry);
  const targetIdx = picked >= 0 && picked !== meIdx ? picked : meIdx > 0 ? meIdx - 1 : meIdx === 0 && members.length > 1 ? 1 : -1;
  if (withRoute && known && targetIdx >= 0 && squads[targetIdx]) {
    const { players } = await loadCompare();
    route = planRoute({
      players, nextGw, gwsLeft, plan, rows, me: rows[meIdx], target: rows[targetIdx],
      mySquad: squads[meIdx]?.picks.map((k) => k.element) ?? [],
      targetSquad: squads[targetIdx]!.picks.map((k) => k.element),
      rivalSquads: rivalsIdx.map((i) => squads[i]!.picks.map((k) => k.element)),
      beat: beat(targetIdx), beatPlus1: beat(targetIdx, 1),
    });
  }
  return { league, gw, gwsLeft, rows, threats, edges, swings, captains, nextGw, planned: !!planned, route };
}
