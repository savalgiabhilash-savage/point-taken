import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCompare, type ComparePlayer } from "@/lib/compare";
import { bestXi, type RatedPlayer } from "@/lib/rate";
import { fpl, pool, CHIP_LABEL } from "@/lib/rivals";
import { INFLUENCERS, type Influencer } from "@/lib/influencers";

// Follow the experts, phase 1 (/experts): the managers a user follows (table follows, migration 0045) and the
// gap check between their squad and the user's.
//
// Their squad = the 15 they owned at the last deadline (FPL hides the next picks until the deadline passes); with a
// Free Hit played it is the week before's, the team they go back to.
// Gap check, over the next 5 GWs (the same numbers as Rate and Rivals):
//   value(squad) = projected points of its best legal XI + the captain (the XI's top projection counted twice)
//   pairs        = for each position, the players only they own (best first) against the players only you own
//                  (worst first), matched in order, so each move keeps your squad legal
//   gain(pair)   = value(your squad with that one swap) − value(your squad)
//   cost(pair)   = his current price − your selling price (from the latest optimizer run, else the current price)
//   match all    = value(their 15) − value(yours), less −4 for each move beyond your free transfers
// Moves are sorted by gain; the first `free transfers` cost nothing, every one after costs −4.
//
// Influencers (lib/influencers.ts): each one's rank now, last GW, the last 5 seasons' finishes (FPL history) and
// squad strength = value(their 15) as above. The app's priority, who is most worth following now:
//   priority = 40% × squad strength + 30% × rank now + 30% × median finish over the last 5 seasons
// each part a percentile among the 20 (1 = best); with fewer than 3 past seasons, the rank-now part takes the record's 30% too.
// Squad strength weighs most because the squad is what you'd copy, and it is judged by our model on the next 5 GWs.

export const FREE_FOLLOWS = 3;
export const MAX_FOLLOWS = 20;
export const TOP_LEAGUE = 314; // FPL's overall league

type Entry = { id: number; player_first_name: string; player_last_name: string; name: string; summary_overall_rank: number | null; summary_overall_points: number | null; summary_event_points: number | null; current_event: number | null };
type Picks = { active_chip: string | null; picks: { element: number; is_captain: boolean; position: number }[] };
type History = { past: { season_name: string; rank: number | null }[] };
type Standings = { standings: { results: { entry: number; entry_name: string; player_name: string; rank: number; total: number; event_total: number }[] } };

export type GapPlayer = { id: number; name: string; team: string; pos: string; price: number; xp5: number };
export type GapMove = { out: GapPlayer; in: GapPlayer; gain: number; cost: number };
export type Followed = {
  entry: number; manager: string; team: string; rank: number | null; total: number | null; gwPoints: number | null; gw: number | null;
  captain: string | null; chip: string | null; squad: GapPlayer[]; // squad: GK, DEF, MID, FWD, best first
  shared: number; moves: GapMove[]; allGain: number; error?: string;
};
export type TopManager = { entry: number; manager: string; team: string; rank: number; total: number; gwPoints: number };
export type InfluencerRow = Influencer & {
  manager: string; rank: number | null; total: number | null; gwPoints: number | null; captain: string | null;
  past: { season: string; rank: number }[]; // the last 5 seasons with a finish, newest first
  lastSeason: number | null; best: number | null; median: number | null; top10k: number;
  strength: number | null; shared: number; priority: number | null; order: number | null; // order: 1 = the app's first pick
};
export type FollowPage = { followed: Followed[]; nextGw: number | null; bank: number; ft: number; mine: number[]; influencers: InfluencerRow[] };

const ORDER = ["GK", "DEF", "MID", "FWD"];
const slim = (p: ComparePlayer): GapPlayer => ({ id: p.id, name: p.name, team: p.team, pos: p.pos, price: p.price, xp5: p.xp5 });
const rated = (p: GapPlayer): RatedPlayer => ({ id: p.id, name: p.name, team: p.team, pos: p.pos, price: p.price, xp5: p.xp5, photo: null });
const value = (ps: GapPlayer[]) => (ps.length === 15 ? bestXi(ps.map(rated)).total : 0);
const r1 = (v: number) => Math.round(v * 10) / 10;

/** The pairs and gains described at the top, for one followed squad. */
export function gapCheck(mine: GapPlayer[], theirs: GapPlayer[], sell: (p: GapPlayer) => number): { moves: GapMove[]; allGain: number; shared: number } {
  const mineIds = new Set(mine.map((p) => p.id)), theirIds = new Set(theirs.map((p) => p.id));
  const base = value(mine);
  const moves: GapMove[] = [];
  for (const pos of ORDER) {
    const ins = theirs.filter((p) => p.pos === pos && !mineIds.has(p.id)).sort((a, b) => b.xp5 - a.xp5);
    const outs = mine.filter((p) => p.pos === pos && !theirIds.has(p.id)).sort((a, b) => a.xp5 - b.xp5);
    ins.forEach((p, i) => {
      const out = outs[i];
      if (!out) return;
      moves.push({ out, in: p, gain: r1(value(mine.map((m) => (m.id === out.id ? p : m))) - base), cost: r1(p.price - sell(out)) });
    });
  }
  moves.sort((a, b) => b.gain - a.gain);
  return { moves, allGain: r1(value(theirs) - base), shared: mine.filter((p) => theirIds.has(p.id)).length };
}

/** FPL's overall top 50 (page 1 of the overall league), for picking whom to follow. */
export async function topManagers(): Promise<TopManager[]> {
  const s = await fpl<Standings>(`leagues-classic/${TOP_LEAGUE}/standings/?page_standings=1`, 1800);
  return s.standings.results.map((r) => ({ entry: r.entry, manager: r.player_name, team: r.entry_name, rank: r.rank, total: r.total, gwPoints: r.event_total }));
}

/** One FPL manager's name and team, to check a team ID before following it. */
export async function entryName(id: number): Promise<{ manager: string; team: string } | null> {
  const e = await fpl<Entry>(`entry/${id}/`, 600).catch(() => null);
  return e ? { manager: `${e.player_first_name} ${e.player_last_name}`.trim(), team: e.name } : null;
}

export async function loadFollowing(sb: SupabaseClient, userId: string): Promise<FollowPage> {
  const [{ data: rows }, { data: st }, { data: runs }, { players, gws }] = await Promise.all([
    sb.from("follows").select("entry_id, manager, team_name").eq("user_id", userId).order("added_at"),
    sb.from("user_team_state").select("picks, bank, free_transfers").eq("user_id", userId).order("gw", { ascending: false }).limit(1),
    sb.from("optimizer_runs").select("transfers").eq("user_id", userId).order("created_at", { ascending: false }).limit(1),
    loadCompare(),
  ]);
  const by = new Map(players.map((p) => [p.id, p]));
  // Compare leaves out players projected under 1 point over 5 GWs (injured, out of favour); squads still hold them, at 0.
  const { data: all } = await sb.from("players").select("fpl_id, web_name, position, now_cost, team:teams(short_name)").range(0, 1499);
  const rest = new Map((all ?? []).map((p) => [p.fpl_id as number, { id: p.fpl_id as number, name: p.web_name as string, team: (p.team as { short_name?: string } | null)?.short_name ?? "?", pos: p.position as string, price: ((p.now_cost as number) ?? 0) / 10, xp5: 0 }]));
  const toGap = (ids: number[]) => ids.map((id): GapPlayer | undefined => { const c = by.get(id); return c ? slim(c) : rest.get(id); }).filter((p): p is GapPlayer => !!p);
  const mine = toGap(((st?.[0]?.picks ?? []) as { element: number }[]).map((p) => p.element));
  const sellMap = ((runs?.[0]?.transfers as { sell?: Record<string, number> } | null)?.sell ?? {}) as Record<string, number>;
  const sell = (p: GapPlayer) => (sellMap[String(p.id)] != null ? sellMap[String(p.id)] / 10 : p.price);

  const followed = await pool(rows ?? [], 6, async (r): Promise<Followed> => {
    const entry = r.entry_id as number;
    const blank: Followed = { entry, manager: (r.manager as string) ?? "", team: (r.team_name as string) ?? "", rank: null, total: null, gwPoints: null, gw: null, captain: null, chip: null, squad: [], shared: 0, moves: [], allGain: 0 };
    try {
      const e = await fpl<Entry>(`entry/${entry}/`, 600);
      const gw = e.current_event;
      const head = { ...blank, manager: `${e.player_first_name} ${e.player_last_name}`.trim(), team: e.name, rank: e.summary_overall_rank, total: e.summary_overall_points, gwPoints: e.summary_event_points, gw };
      if (!gw) return { ...head, error: "No squad yet this season" };
      const picks = await fpl<Picks>(`entry/${entry}/event/${gw}/picks/`, 1800);
      const owned = picks.active_chip === "freehit" && gw > 1 ? await fpl<Picks>(`entry/${entry}/event/${gw - 1}/picks/`, 1800).catch(() => picks) : picks;
      const squad = toGap(owned.picks.map((k) => k.element)).sort((a, b) => ORDER.indexOf(a.pos) - ORDER.indexOf(b.pos) || b.xp5 - a.xp5);
      const cap = picks.picks.find((k) => k.is_captain);
      const gap = mine.length === 15 && squad.length === 15 ? gapCheck(mine, squad, sell) : { moves: [], allGain: 0, shared: 0 };
      return { ...head, captain: cap ? by.get(cap.element)?.name ?? null : null, chip: picks.active_chip ? CHIP_LABEL[picks.active_chip] ?? picks.active_chip : null, squad, ...gap };
    } catch {
      return { ...blank, error: "FPL didn't answer for this team; try again shortly" };
    }
  });

  // Influencers: entry, history and the last deadline's squad, cached 10–30 min like the rest.
  const mineIds = new Set(mine.map((p) => p.id));
  const rowsI = await pool(INFLUENCERS, 8, async (inf): Promise<InfluencerRow> => {
    const row: InfluencerRow = { ...inf, manager: "", rank: null, total: null, gwPoints: null, captain: null, past: [], lastSeason: null, best: null, median: null, top10k: 0, strength: null, shared: 0, priority: null, order: null };
    try {
      const [e, h] = await Promise.all([fpl<Entry>(`entry/${inf.entry}/`, 1800), fpl<History>(`entry/${inf.entry}/history/`, 1800)]);
      const past = h.past.filter((x) => x.rank && x.rank > 0).slice(-5).reverse().map((x) => ({ season: x.season_name, rank: x.rank! }));
      const ranks = past.map((x) => x.rank).sort((a, b) => a - b);
      Object.assign(row, {
        manager: `${e.player_first_name} ${e.player_last_name}`.trim(), rank: e.summary_overall_rank, total: e.summary_overall_points, gwPoints: e.summary_event_points,
        past, lastSeason: h.past.at(-1)?.rank || null, best: ranks[0] ?? null, top10k: ranks.filter((r) => r <= 10_000).length,
        median: ranks.length ? (ranks.length % 2 ? ranks[(ranks.length - 1) / 2] : (ranks[ranks.length / 2 - 1] + ranks[ranks.length / 2]) / 2) : null,
      });
      if (e.current_event) {
        const picks = await fpl<Picks>(`entry/${inf.entry}/event/${e.current_event}/picks/`, 1800);
        const owned = picks.active_chip === "freehit" && e.current_event > 1 ? await fpl<Picks>(`entry/${inf.entry}/event/${e.current_event - 1}/picks/`, 1800).catch(() => picks) : picks;
        const squad = toGap(owned.picks.map((k) => k.element));
        const cap = picks.picks.find((k) => k.is_captain);
        row.captain = cap ? by.get(cap.element)?.name ?? null : null;
        row.strength = squad.length === 15 ? r1(value(squad)) : null;
        row.shared = squad.filter((p) => mineIds.has(p.id)).length;
      }
    } catch { /* shown without numbers */ }
    return row;
  });
  // Percentile among those with a value: 1 = best. Lower is better for ranks, higher for strength.
  const pctOf = (v: number | null, all: (number | null)[], higher: boolean) => {
    const xs = all.filter((x): x is number => x != null);
    if (v == null || xs.length < 2) return null;
    return xs.filter((x) => (higher ? x < v : x > v)).length / (xs.length - 1);
  };
  for (const r of rowsI) {
    const st5 = pctOf(r.strength, rowsI.map((x) => x.strength), true);
    const now = pctOf(r.rank, rowsI.map((x) => x.rank), false);
    // A record needs 3 seasons or more: one great season is luck as often as skill.
    const rec = r.past.length >= 3 ? pctOf(r.median, rowsI.map((x) => (x.past.length >= 3 ? x.median : null)), false) : null;
    if (st5 == null || now == null) continue;
    r.priority = Math.round(100 * (0.4 * st5 + (rec == null ? 0.6 * now : 0.3 * now + 0.3 * rec)));
  }
  [...rowsI].filter((r) => r.priority != null).sort((a, b) => b.priority! - a.priority!).forEach((r, i) => { r.order = i + 1; });

  const s = st?.[0];
  return { influencers: rowsI, followed, nextGw: gws[0] ?? null, bank: ((s?.bank as number | null) ?? 0) / 10, ft: (s?.free_transfers as number | null) ?? 1, mine: mine.map((p) => p.id) };
}
