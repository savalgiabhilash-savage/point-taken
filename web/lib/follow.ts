import type { SupabaseClient } from "@supabase/supabase-js";
import { effectiveState, type Done } from "@/lib/my-state";
import { loadCompare, type ComparePlayer } from "@/lib/compare";
import { bestXi, type RatedPlayer } from "@/lib/rate";
import { fpl, pool, CHIP_LABEL } from "@/lib/rivals";
import { INFLUENCERS, type Influencer } from "@/lib/influencers";

// Follow the experts (/experts): the managers a user follows (table follows, migration 0045), the gap check between
// their squad and the user's, the 20 experts, the top 1,000 as a crowd, the experts' tips and a scoreboard.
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
//
// Crowd (top 1,000 from worker experts.py --top, or the 20 experts): for each player they own that you don't, the best
// single swap = him in for your same-position player whose swap scores best, gain = value(yours with it) − value(yours).
// Scoreboard: actual points per GW, net of hits, for you, each expert, the top-1,000 average and our Best XI (a fresh
// £100m team each week, worker predict.py: a reference, not a manager who has to make transfers).

export const FREE_FOLLOWS = 3;
export const MAX_FOLLOWS = 20;
export const TOP_LEAGUE = 314; // FPL's overall league

type Entry = { id: number; player_first_name: string; player_last_name: string; name: string; summary_overall_rank: number | null; summary_overall_points: number | null; summary_event_points: number | null; current_event: number | null };
type Pick = { element: number; is_captain: boolean; is_vice_captain?: boolean; position: number; multiplier?: number };
type Picks = { active_chip: string | null; picks: Pick[] };
type History = { past: { season_name: string; rank: number | null }[]; current: { event: number; points: number; event_transfers_cost: number }[] };
type Standings = { standings: { results: { entry: number; entry_name: string; player_name: string; rank: number; total: number; event_total: number }[] } };

export type GapPlayer = { id: number; name: string; team: string; pos: string; price: number; xp5: number };
export type GapMove = { out: GapPlayer; in: GapPlayer; gain: number; cost: number };
export type Followed = {
  entry: number; manager: string; team: string; rank: number | null; total: number | null; gwPoints: number | null; gw: number | null;
  captain: string | null; chip: string | null; squad: GapPlayer[]; // squad: GK, DEF, MID, FWD, best first
  shared: number; moves: GapMove[]; allGain: number; error?: string;
};
export type ManagerView = Followed & { captainId: number | null; vice: number | null; bench: number[] }; // bench: in FPL's bench order
export type TopManager = { entry: number; manager: string; team: string; rank: number; total: number; gwPoints: number };
export type InfluencerRow = Influencer & {
  manager: string; rank: number | null; total: number | null; gwPoints: number | null; captain: string | null;
  past: { season: string; rank: number }[]; // the last 5 seasons with a finish, newest first
  lastSeason: number | null; best: number | null; median: number | null; top10k: number;
  strength: number | null; shared: number; priority: number | null; order: number | null; // order: 1 = the app's first pick
  squadIds: number[]; gwPts: Record<number, number>; // points per GW net of hits, for the Scoreboard
};
/** The signed-in user's side of every comparison, and the projections. */
export type Ctx = {
  by: Map<number, ComparePlayer>; toGap: (ids: number[]) => GapPlayer[]; mine: GapPlayer[]; sell: (p: GapPlayer) => number;
  bank: number; ft: number; nextGw: number | null; entry: number | null;
};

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

/** The best single swap bringing `p` into your squad: the same-position player whose swap scores best. */
export function bestSwap(mine: GapPlayer[], p: GapPlayer, sell: (p: GapPlayer) => number): GapMove | null {
  if (mine.length !== 15 || mine.some((m) => m.id === p.id)) return null;
  const base = value(mine);
  let best: GapMove | null = null;
  for (const out of mine.filter((m) => m.pos === p.pos)) {
    const gain = r1(value(mine.map((m) => (m.id === out.id ? p : m))) - base);
    if (!best || gain > best.gain) best = { out, in: p, gain, cost: r1(p.price - sell(out)) };
  }
  return best;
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

export async function loadCtx(sb: SupabaseClient, userId: string | null): Promise<Ctx> {
  const none = Promise.resolve({ data: null as null | Record<string, unknown>[] });
  const [{ data: st }, { data: prof }, { data: runs }, { players, gws }, { data: all }] = await Promise.all([
    userId ? sb.from("user_team_state").select("picks, bank, free_transfers").eq("user_id", userId).order("gw", { ascending: false }).limit(1) : none,
    userId ? sb.from("profiles").select("fpl_entry_id").eq("id", userId).limit(1) : none, // a screenshot upload's row has no team ID
    userId ? sb.from("optimizer_runs").select("transfers").eq("user_id", userId).order("created_at", { ascending: false }).limit(1) : none,
    loadCompare(),
    sb.from("players").select("fpl_id, web_name, position, now_cost, team:teams(short_name)").range(0, 1499),
  ]);
  const by = new Map(players.map((p) => [p.id, p]));
  // Compare leaves out players projected under 1 point over 5 GWs (injured, out of favour); squads still hold them, at 0.
  const rest = new Map((all ?? []).map((p) => [p.fpl_id as number, { id: p.fpl_id as number, name: p.web_name as string, team: (p.team as { short_name?: string } | null)?.short_name ?? "?", pos: p.position as string, price: ((p.now_cost as number) ?? 0) / 10, xp5: 0 }]));
  const toGap = (ids: number[]) => ids.map((id): GapPlayer | undefined => { const c = by.get(id); return c ? slim(c) : rest.get(id); }).filter((p): p is GapPlayer => !!p);
  const s = st?.[0];
  const tr = (runs?.[0]?.transfers ?? null) as { sell?: Record<string, number>; confirmed?: Done } | null;
  const sellMap = (tr?.sell ?? {}) as Record<string, number>;
  // After any moves done in FPL (lib/my-state.ts), as on My Team and Transfers.
  const eff = effectiveState(
    { squad: ((s?.picks ?? []) as { element: number }[]).map((p) => p.element), bank: (s?.bank as number | null) ?? 0, ft: (s?.free_transfers as number | null) ?? 1 },
    tr?.confirmed, sellMap, (id) => { const c = rest.get(id); return c ? Math.round(c.price * 10) : undefined; },
  );
  return {
    by, toGap, mine: toGap(eff.squad),
    sell: (p) => (sellMap[String(p.id)] != null ? sellMap[String(p.id)] / 10 : p.price),
    bank: (eff.bank ?? 0) / 10, ft: eff.ft ?? 1, nextGw: gws[0] ?? null,
    entry: (prof?.[0]?.fpl_entry_id as number | null) ?? null,
  };
}

/** One manager's squad at the last deadline (a Free Hit's week before), captain, vice, bench order and the gap check. */
export async function loadManager(ctx: Ctx, entry: number, known?: { manager?: string; team?: string }): Promise<ManagerView> {
  const blank: ManagerView = { entry, manager: known?.manager ?? "", team: known?.team ?? "", rank: null, total: null, gwPoints: null, gw: null, captain: null, chip: null, squad: [], shared: 0, moves: [], allGain: 0, captainId: null, vice: null, bench: [] };
  try {
    const e = await fpl<Entry>(`entry/${entry}/`, 600);
    const gw = e.current_event;
    const head = { ...blank, manager: `${e.player_first_name} ${e.player_last_name}`.trim(), team: e.name, rank: e.summary_overall_rank, total: e.summary_overall_points, gwPoints: e.summary_event_points, gw };
    if (!gw) return { ...head, error: "No squad yet this season" };
    const picks = await fpl<Picks>(`entry/${entry}/event/${gw}/picks/`, 1800);
    const owned = picks.active_chip === "freehit" && gw > 1 ? await fpl<Picks>(`entry/${entry}/event/${gw - 1}/picks/`, 1800).catch(() => picks) : picks;
    const squad = ctx.toGap(owned.picks.map((k) => k.element)).sort((a, b) => ORDER.indexOf(a.pos) - ORDER.indexOf(b.pos) || b.xp5 - a.xp5);
    const cap = owned.picks.find((k) => k.is_captain);
    const vice = owned.picks.find((k) => k.is_vice_captain);
    const gap = ctx.mine.length === 15 && squad.length === 15 ? gapCheck(ctx.mine, squad, ctx.sell) : { moves: [], allGain: 0, shared: 0 };
    return {
      ...head, ...gap, squad,
      captain: cap ? ctx.toGap([cap.element])[0]?.name ?? null : null,
      chip: picks.active_chip ? CHIP_LABEL[picks.active_chip] ?? picks.active_chip : null,
      captainId: cap?.element ?? null, vice: vice?.element ?? null,
      bench: owned.picks.filter((k) => k.position > 11).sort((a, b) => a.position - b.position).map((k) => k.element),
    };
  } catch {
    return { ...blank, error: "FPL didn't answer for this team; try again shortly" };
  }
}

export async function loadFollowed(sb: SupabaseClient, userId: string, ctx: Ctx): Promise<Followed[]> {
  const { data: rows } = await sb.from("follows").select("entry_id, manager, team_name").eq("user_id", userId).order("added_at");
  return pool(rows ?? [], 6, (r) => loadManager(ctx, r.entry_id as number, { manager: r.manager as string, team: r.team_name as string }));
}

/** The 20 experts with their record, squad strength and the app's priority (see the top of this file). */
export async function loadInfluencers(ctx: Ctx): Promise<InfluencerRow[]> {
  const mineIds = new Set(ctx.mine.map((p) => p.id));
  const rows = await pool(INFLUENCERS, 8, async (inf): Promise<InfluencerRow> => {
    const row: InfluencerRow = { ...inf, manager: "", rank: null, total: null, gwPoints: null, captain: null, past: [], lastSeason: null, best: null, median: null, top10k: 0, strength: null, shared: 0, priority: null, order: null, squadIds: [], gwPts: {} };
    try {
      const [e, h] = await Promise.all([fpl<Entry>(`entry/${inf.entry}/`, 1800), fpl<History>(`entry/${inf.entry}/history/`, 1800)]);
      const past = h.past.filter((x) => x.rank && x.rank > 0).slice(-5).reverse().map((x) => ({ season: x.season_name, rank: x.rank! }));
      const ranks = past.map((x) => x.rank).sort((a, b) => a - b);
      Object.assign(row, {
        manager: `${e.player_first_name} ${e.player_last_name}`.trim(), rank: e.summary_overall_rank, total: e.summary_overall_points, gwPoints: e.summary_event_points,
        past, lastSeason: h.past.at(-1)?.rank || null, best: ranks[0] ?? null, top10k: ranks.filter((r) => r <= 10_000).length,
        median: ranks.length ? (ranks.length % 2 ? ranks[(ranks.length - 1) / 2] : (ranks[ranks.length / 2 - 1] + ranks[ranks.length / 2]) / 2) : null,
        gwPts: Object.fromEntries(h.current.map((c) => [c.event, c.points - c.event_transfers_cost])),
      });
      if (e.current_event) {
        const picks = await fpl<Picks>(`entry/${inf.entry}/event/${e.current_event}/picks/`, 1800);
        const owned = picks.active_chip === "freehit" && e.current_event > 1 ? await fpl<Picks>(`entry/${inf.entry}/event/${e.current_event - 1}/picks/`, 1800).catch(() => picks) : picks;
        const squad = ctx.toGap(owned.picks.map((k) => k.element));
        const cap = picks.picks.find((k) => k.is_captain);
        row.captain = cap ? ctx.toGap([cap.element])[0]?.name ?? null : null;
        row.strength = squad.length === 15 ? r1(value(squad)) : null;
        row.shared = squad.filter((p) => mineIds.has(p.id)).length;
        row.squadIds = squad.map((p) => p.id);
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
  for (const r of rows) {
    const st5 = pctOf(r.strength, rows.map((x) => x.strength), true);
    const now = pctOf(r.rank, rows.map((x) => x.rank), false);
    // A record needs 3 seasons or more: one great season is luck as often as skill.
    const rec = r.past.length >= 3 ? pctOf(r.median, rows.map((x) => (x.past.length >= 3 ? x.median : null)), false) : null;
    if (st5 == null || now == null) continue;
    r.priority = Math.round(100 * (0.4 * st5 + (rec == null ? 0.6 * now : 0.3 * now + 0.3 * rec)));
  }
  [...rows].filter((r) => r.priority != null).sort((a, b) => b.priority! - a.priority!).forEach((r, i) => { r.order = i + 1; });
  return rows;
}

// -- Crowd: the top 1,000 (worker experts.py --top, table top_crowd) or the 20 experts --------------------------
type Count = { id: number; own: number; start: number; cap: number; in: number; out: number };
export type CrowdRow = GapPlayer & Count & { mine: boolean; swap: GapMove | null };
export type Crowd = { gw: number; sample: number; rows: CrowdRow[]; chips: Record<string, number>; points: Record<string, number> };

function crowdRows(ctx: Ctx, counts: Count[]): CrowdRow[] {
  const mineIds = new Set(ctx.mine.map((p) => p.id));
  return counts.flatMap((c) => {
    const p = ctx.toGap([c.id])[0];
    return p ? [{ ...p, ...c, mine: mineIds.has(c.id), swap: mineIds.has(c.id) ? null : bestSwap(ctx.mine, p, ctx.sell) }] : [];
  });
}

export async function loadTopCrowd(sb: SupabaseClient, ctx: Ctx): Promise<Crowd | null> {
  const { data } = await sb.from("top_crowd").select("gw, sample, picks, chips, points").order("gw", { ascending: false }).limit(1).maybeSingle();
  if (!data) return null;
  const all = data.picks as Count[];
  const top = all.slice(0, 120); // the most owned, plus anyone bought or sold further down
  const moved = all.slice(120).filter((p) => p.in || p.out);
  return { gw: data.gw as number, sample: data.sample as number, rows: crowdRows(ctx, [...top, ...moved]), chips: (data.chips ?? {}) as Record<string, number>, points: (data.points ?? {}) as Record<string, number> };
}

/** The 20 experts as a crowd: how many own and captain each player (start = own: no XI detail here). */
export function expertsCrowd(ctx: Ctx, rows: InfluencerRow[]): Crowd {
  const counts = new Map<number, Count>();
  for (const r of rows) for (const id of r.squadIds) {
    const c = counts.get(id) ?? { id, own: 0, start: 0, cap: 0, in: 0, out: 0 };
    c.own++; c.start++;
    if (ctx.toGap([id])[0]?.name === r.captain) c.cap++;
    counts.set(id, c);
  }
  return { gw: 0, sample: rows.filter((r) => r.squadIds.length).length, rows: crowdRows(ctx, [...counts.values()].sort((a, b) => b.own - a.own)), chips: {}, points: {} };
}

// -- Tips: the experts' videos and the picks read from them (worker experts.py --tips, table expert_tips) --------
export type TipPick = { kind: string; player?: string; player_id?: number | null; chip?: string };
export type Tip = { entry: number; url: string; title: string; published_at: string; gw: number | null; picks: TipPick[]; line: string | null };
export async function loadTips(sb: SupabaseClient, opts: { entry?: number; limit?: number } = {}): Promise<Tip[]> {
  let q = sb.from("expert_tips").select("entry, url, title, published_at, gw, picks, line").order("published_at", { ascending: false }).limit(opts.limit ?? 40);
  if (opts.entry) q = q.eq("entry", opts.entry);
  const { data } = await q;
  return (data ?? []) as Tip[];
}

// -- Scoreboard --------------------------------------------------------------------------------------------------
export type ScoreRow = { key: string; label: string; kind: "you" | "model" | "crowd" | "expert"; entry?: number; pts: (number | null)[]; total: number | null };
export async function loadScoreboard(sb: SupabaseClient, ctx: Ctx, experts: InfluencerRow[], crowd: Crowd | null, n = 5): Promise<{ gws: number[]; rows: ScoreRow[] }> {
  const [{ data: preds }, mineH] = await Promise.all([
    sb.from("gw_predictions").select("gw, actual_pts").eq("variant", "capped").eq("scored", true).order("gw", { ascending: false }).limit(12),
    ctx.entry ? fpl<History>(`entry/${ctx.entry}/history/`, 600).catch(() => null) : Promise.resolve(null),
  ]);
  const model = new Map((preds ?? []).map((p) => [p.gw as number, Number(p.actual_pts)]));
  // Finished gameweeks only: the one being played has partial points (and the Best XI is scored once it's over).
  const last = Math.max(0, ...model.keys());
  const finished = Object.keys(experts.find((e) => Object.keys(e.gwPts).length)?.gwPts ?? {}).map(Number).filter((g) => g <= last).sort((a, b) => a - b);
  const gws = finished.slice(-n);
  const row = (key: string, label: string, kind: ScoreRow["kind"], get: (gw: number) => number | null | undefined, entry?: number): ScoreRow => {
    const pts = gws.map((g) => { const v = get(g); return v == null || Number.isNaN(v) ? null : Math.round(v * 10) / 10; });
    return { key, label, kind, entry, pts, total: pts.every((v) => v != null) ? Math.round(pts.reduce((s, v) => s + v!, 0) * 10) / 10 : null };
  };
  const rows: ScoreRow[] = [];
  if (mineH) { const m = new Map(mineH.current.map((c) => [c.event, c.points - c.event_transfers_cost])); rows.push(row("you", "You", "you", (g) => m.get(g))); }
  rows.push(row("model", "Our Best XI (a fresh £100m team each week)", "model", (g) => model.get(g)));
  if (crowd) rows.push(row("crowd", `Top ${crowd.sample.toLocaleString("en-GB")} average`, "crowd", (g) => crowd.points[String(g)]));
  for (const e of experts) rows.push(row(`e${e.entry}`, e.name, "expert", (g) => e.gwPts[g], e.entry));
  rows.sort((a, b) => (b.total ?? -1) - (a.total ?? -1));
  return { gws, rows };
}
