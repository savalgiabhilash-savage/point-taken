// Transfers → Planner and Optimizer plan: shared, client-safe maths (no server imports).
//
// A plan is a list of weeks, each with transfers (out → in) and an optional chip. Walking the weeks in order:
//   squad      = last week's squad (a Free Hit week's squad reverts) with this week's moves applied
//   bank       = last bank + selling price of players out - price of players in
//   free transfers: start with your real count; after a normal week next = min(5, max(0, free - used) + 1);
//                   a Wildcard / Free Hit week uses none and adds none (as in the worker's sync_team.py)
//   hits       = max(0, used - free) x 4 (none on a Wildcard / Free Hit week)
//   points     = best XI by that week's projected points (1 GK, >= 3 DEF, >= 2 MID, >= 1 FWD), captain = the
//                highest; Bench Boost counts the bench, Triple Captain the captain x3; minus hits
// Prices: an owned player sells at his FPL selling price (purchase + half the rise, saved with each optimizer
// run), anyone bought in the plan at his current price. Price changes during the plan are not predicted.

export type Pos = "GK" | "DEF" | "MID" | "FWD";
export type Chip = "wildcard" | "freehit" | "bboost" | "3xc";
export const CHIPS: { key: Chip; label: string }[] = [
  { key: "wildcard", label: "Wildcard" },
  { key: "freehit", label: "Free Hit" },
  { key: "bboost", label: "Bench Boost" },
  { key: "3xc", label: "Triple Captain" },
];
export const CHIP_HALF_END = 19; // each chip comes twice: GW1-19, then a fresh set for GW20-38
export const HIT = 4;
export const MAX_FT = 5;

export type PPlayer = {
  id: number;
  name: string;
  team: string; // club short name
  pos: Pos;
  price: number; // tenths of £m (current)
  status: string;
  own: number; // % owned
  xp: number[]; // projected points per plan GW, aligned with PlanData.gws
};

export type PlanData = {
  gws: number[];
  players: PPlayer[];
  opp: Record<number, Record<string, string>>; // gw -> club -> "v BOU (H)"
  start: { squad: number[]; bank: number; ft: number; chips: string[]; sell: Record<string, number> };
};

export type Move = { out: number; in: number };
export type WeekPlan = { moves: Move[]; chip?: Chip | null };
export type Plan = { base: number; weeks: Record<string, WeekPlan> };

export type Lineup = { start: number[]; bench: number[]; cap: number | null; vice: number | null; pts: number };

const NEED: Record<Pos, number> = { GK: 1, DEF: 3, MID: 2, FWD: 1 };
const SQUAD: Record<Pos, number> = { GK: 2, DEF: 5, MID: 5, FWD: 3 };

/** Best XI for one GW: the top GK, the formation minimums (3 DEF, 2 MID, 1 FWD) by points, then the best 4
 *  outfielders left. Greedy is optimal here because the rules are only minimums plus a fixed total of 11.
 *  Bench: the other GK first, then outfielders by points (who comes on first). */
export function bestXI(ids: number[], gi: number, byId: Map<number, PPlayer>): Lineup {
  const ps = ids.map((id) => byId.get(id)).filter((p): p is PPlayer => !!p);
  const x = (p: PPlayer) => p.xp[gi] ?? 0;
  const sorted = [...ps].sort((a, b) => x(b) - x(a));
  const start: PPlayer[] = [];
  for (const pos of ["GK", "DEF", "MID", "FWD"] as Pos[]) start.push(...sorted.filter((p) => p.pos === pos).slice(0, NEED[pos]));
  for (const p of sorted) if (start.length < 11 && p.pos !== "GK" && !start.includes(p)) start.push(p);
  const rest = sorted.filter((p) => !start.includes(p));
  const bench = [...rest.filter((p) => p.pos === "GK"), ...rest.filter((p) => p.pos !== "GK")];
  const byX = [...start].sort((a, b) => x(b) - x(a));
  return {
    start: start.map((p) => p.id),
    bench: bench.map((p) => p.id),
    cap: byX[0]?.id ?? null,
    vice: byX[1]?.id ?? null,
    pts: start.reduce((s, p) => s + x(p), 0) + (byX[0] ? x(byX[0]) : 0),
  };
}

export type WeekState = {
  gw: number;
  gi: number;
  squad: number[];
  moves: Move[]; // the valid moves actually applied
  dropped: number; // moves that no longer fit (an earlier week changed) and were skipped
  chip: Chip | null;
  bankBefore: number;
  bank: number;
  ft: number; // free transfers available this week
  used: number;
  hits: number;
  lineup: Lineup;
  pts: number; // XI + captain (+ bench / x3 with chips) - hits
};

/** Price to sell an owned player at: his saved FPL selling price if he's still from the real squad (not sold and
 *  bought back in the plan, which resets his price), else current. */
const sellPrice = (id: number, d: PlanData, byId: Map<number, PPlayer>, original: Set<number>) =>
  original.has(id) && d.start.sell[String(id)] != null ? d.start.sell[String(id)] : (byId.get(id)?.price ?? 0);

/** Walk the plan week by week (see the header). */
export function simulate(d: PlanData, plan: Plan, byId: Map<number, PPlayer>): WeekState[] {
  let original = new Set(d.start.squad);
  let squad = [...d.start.squad];
  let bank = d.start.bank;
  let ft = d.start.ft;
  const out: WeekState[] = [];
  d.gws.forEach((gw, gi) => {
    const wp = plan.weeks[String(gw)] ?? { moves: [] };
    // A chip saved for a week you no longer hold (e.g. played it in FPL since) is ignored, so it can't inflate the
    // total. Only checked when FPL's chip list is known (an empty list could just mean not synced yet).
    const chip = wp.chip && (!d.start.chips?.length || chipsFor(gw, d, plan).includes(wp.chip)) ? wp.chip : null;
    const before = { squad: [...squad], bank, original: new Set(original) };
    const cur = [...squad];
    let b = bank;
    const applied: Move[] = [];
    // A week's moves happen together in FPL, so a move that breaks the 3-per-club limit only because of the
    // order they're listed in is tried again after the others (a Wildcard can swap a whole club's players).
    let pending = [...wp.moves];
    for (let progress = true; progress && pending.length; ) {
      progress = false;
      const left: Move[] = [];
      for (const m of pending) {
        const o = byId.get(m.out);
        const i = byId.get(m.in);
        const k = cur.indexOf(m.out);
        if (!o || !i || k < 0 || cur.includes(m.in) || o.pos !== i.pos) { left.push(m); continue; }
        // FPL's 3-per-club limit (an earlier week's change can make a later move break it).
        if (i.team !== o.team && cur.filter((id) => byId.get(id)?.team === i.team).length >= 3) { left.push(m); continue; }
        cur[k] = m.in;
        b += sellPrice(m.out, d, byId, original) - i.price;
        original.delete(m.out);
        applied.push(m);
        progress = true;
      }
      pending = left;
    }
    const dropped = pending.length;
    const free = chip === "wildcard" || chip === "freehit";
    const used = applied.length;
    const hits = free ? 0 : Math.max(0, used - ft);
    const lineup = bestXI(cur, gi, byId);
    const x = (id: number) => byId.get(id)?.xp[gi] ?? 0;
    let pts = lineup.pts - hits * HIT;
    if (chip === "bboost") pts += lineup.bench.reduce((s, id) => s + x(id), 0);
    if (chip === "3xc" && lineup.cap != null) pts += x(lineup.cap);
    out.push({ gw, gi, squad: cur, moves: applied, dropped, chip, bankBefore: before.bank, bank: b, ft, used, hits, lineup, pts });
    if (chip === "freehit") {
      squad = before.squad; // the Free Hit squad lasts one week
      bank = before.bank;
      original = before.original;
    } else {
      squad = cur;
      bank = b;
    }
    if (!free) ft = Math.min(MAX_FT, Math.max(0, ft - used) + 1);
  });
  return out;
}

/** Chips this week could use: held in that half of the season (your real chips in the current half, from FPL;
 *  a fresh set in the next half) and not already planned for another week in the same half. */
export function chipsFor(gw: number, d: PlanData, plan: Plan): Chip[] {
  const half = (g: number) => (g <= CHIP_HALF_END ? 1 : 2);
  // Your real chips for the half you're in now (FPL's list); a fresh set only for the next half.
  const held = half(gw) === half(d.gws[0]) ? new Set(d.start.chips) : new Set<string>(CHIPS.map((c) => c.key));
  const taken = new Set(
    Object.entries(plan.weeks)
      .filter(([g, w]) => Number(g) !== gw && half(Number(g)) === half(gw) && w.chip)
      .map(([, w]) => w.chip as string),
  );
  return CHIPS.map((c) => c.key).filter((c) => held.has(c) && !taken.has(c));
}

/** Add a transfer to a week, folding it into the week's earlier moves: selling someone bought this week
 *  replaces that buy, and buying back someone sold this week cancels that sale. */
export function addMove(moves: Move[], out: number, inn: number): Move[] {
  const boughtNow = moves.findIndex((m) => m.in === out);
  let next = [...moves];
  if (boughtNow >= 0) next[boughtNow] = { out: next[boughtNow].out, in: inn };
  else next.push({ out, in: inn });
  next = next.filter((m) => m.out !== m.in);
  return next;
}

/** Players who could replace `out` this week: same position, affordable (bank + his selling price), not
 *  already in the squad, at most 3 from a club, and not marked unavailable (left the club / on loan). */
export function candidates(w: WeekState, outId: number, d: PlanData, byId: Map<number, PPlayer>): { p: PPlayer; affordable: boolean }[] {
  const o = byId.get(outId);
  if (!o) return [];
  const original = new Set(d.start.squad);
  const budget = w.bank + sellPrice(outId, d, byId, original);
  const clubs = new Map<string, number>();
  for (const id of w.squad) if (id !== outId) { const t = byId.get(id)?.team; if (t) clubs.set(t, (clubs.get(t) ?? 0) + 1); }
  return d.players
    .filter((p) => p.pos === o.pos && !w.squad.includes(p.id) && p.status !== "u" && (clubs.get(p.team) ?? 0) < 3)
    .map((p) => ({ p, affordable: p.price <= budget }));
}

/** Projected points from this week to the end of the plan. */
export const xpRest = (p: PPlayer, gi: number) => p.xp.slice(gi).reduce((s, v) => s + v, 0);

/** Drop weeks that have passed (the real squad has moved on). */
export function current(plan: Plan | null, gws: number[]): Plan {
  if (!plan) return { base: gws[0], weeks: {} };
  const keep = Object.fromEntries(Object.entries(plan.weeks).filter(([g]) => gws.includes(Number(g))));
  return { base: gws[0], weeks: keep };
}

export const squadValid = (ids: number[], byId: Map<number, PPlayer>) =>
  (["GK", "DEF", "MID", "FWD"] as Pos[]).every((pos) => ids.filter((id) => byId.get(id)?.pos === pos).length === SQUAD[pos]);
