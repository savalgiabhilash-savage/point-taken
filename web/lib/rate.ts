import { loadCompare, type ComparePlayer } from "@/lib/compare";

// Rate my team: a 0–100 score for any FPL squad, from the same projections as the rest of the app.
//
//   yours = projected points of the squad's best XI over the next 5 GWs (best legal formation), + captain
//           (the XI's highest-projected player counted twice)
//   best  = the same for the best XI money can buy: XI budget = squad value + bank − the 4 cheapest
//           bench slots the squad actually has (so you're compared with what your budget allows), 3-per-club
//   score = 100 × yours ÷ best, capped at 99
// The "best" XI is found by a priced greedy search (each player worth xPts − λ × price; λ is raised until the
// XI fits the budget), tried for every legal formation. It's a close, fast stand-in for the optimizer.
// Weakest spots: for each squad player, the same-position player not already owned, costing no more than his
// price + bank (3-per-club kept), that most improves the best XI + captain: the three biggest single-transfer gains. Prices are current
// prices; FPL's selling price can be a little lower.

export const FPL = "https://fantasy.premierleague.com/api";
const UA = "Mozilla/5.0 point-taken (FPL assistant)";
const FORMATIONS = [[3, 4, 3], [3, 5, 2], [4, 4, 2], [4, 3, 3], [4, 5, 1], [5, 3, 2], [5, 4, 1], [5, 2, 3]] as const;
const POS = ["GK", "DEF", "MID", "FWD"] as const;

export type RatedPlayer = { id: number; name: string; team: string; pos: string; price: number; xp5: number; photo: string | null };
export type Upgrade = {
  out: RatedPlayer; in: RatedPlayer; gain: number;
  // For the explanation (lib/rate-why.ts):
  outStarts: boolean; // the player going out is in the squad's best XI today
  added: RatedPlayer[]; dropped: RatedPlayer[]; // other players who enter / leave the best XI because of the move
  capGain: number; // change in the captain's extra points (part of `gain`)
  betterAtPrice: number; // same-position players costing no more than `out` who are projected more
  next: { p: RatedPlayer; gain: number } | null; // the second-best replacement
};
export type Rating = {
  entry: number; teamName: string; gw: number;
  score: number; tier: string; yours: number; best: number;
  xi: RatedPlayer[]; bench: RatedPlayer[]; captain: RatedPlayer | null;
  upgrades: Upgrade[]; bank: number; value: number; horizon: number;
};

const slim = (p: ComparePlayer): RatedPlayer => ({ id: p.id, name: p.name, team: p.team, pos: p.pos, price: p.price, xp5: p.xp5, photo: p.photo });

export function tierFor(score: number): string {
  return score >= 90 ? "Elite" : score >= 80 ? "Strong" : score >= 70 ? "Decent" : "Needs work";
}

/** Best legal XI (by xp5) from a set of players, with its total incl. captain. */
export function bestXi(pool: RatedPlayer[]): { xi: RatedPlayer[]; total: number } {
  const by = (pos: string) => pool.filter((p) => p.pos === pos).sort((a, b) => b.xp5 - a.xp5);
  let best = { xi: [] as RatedPlayer[], total: -1 };
  for (const [d, m, f] of FORMATIONS) {
    const xi = [...by("GK").slice(0, 1), ...by("DEF").slice(0, d), ...by("MID").slice(0, m), ...by("FWD").slice(0, f)];
    if (xi.length !== 11) continue;
    const total = xi.reduce((s, p) => s + p.xp5, 0) + Math.max(...xi.map((p) => p.xp5));
    if (total > best.total) best = { xi, total };
  }
  return best;
}

/** Highest-projected XI that fits `budget` (£m), 3 per club, every formation tried. */
function bestAffordableXi(all: RatedPlayer[], budget: number): number {
  let best = 0;
  for (const [d, m, f] of FORMATIONS) {
    const need: Record<string, number> = { GK: 1, DEF: d, MID: m, FWD: f };
    const pick = (lam: number) => {
      const club = new Map<string, number>();
      const got: Record<string, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
      const xi: RatedPlayer[] = [];
      for (const p of [...all].sort((a, b) => (b.xp5 - lam * b.price) - (a.xp5 - lam * a.price))) {
        if (got[p.pos] >= need[p.pos] || (club.get(p.team) ?? 0) >= 3) continue;
        xi.push(p); got[p.pos]++; club.set(p.team, (club.get(p.team) ?? 0) + 1);
        if (xi.length === 11) break;
      }
      return xi;
    };
    let lo = 0, hi = 5, found: RatedPlayer[] | null = null;
    for (let i = 0; i < 30; i++) {
      const lam = (lo + hi) / 2;
      const xi = pick(lam);
      if (xi.reduce((s, p) => s + p.price, 0) <= budget) { found = xi; hi = lam; } else lo = lam;
    }
    if (found && found.length === 11) {
      const total = found.reduce((s, p) => s + p.xp5, 0) + Math.max(...found.map((p) => p.xp5));
      best = Math.max(best, total);
    }
  }
  return best;
}

async function fpl<T>(path: string): Promise<T> {
  const res = await fetch(`${FPL}/${path}`, { headers: { "User-Agent": UA, Accept: "application/json" }, next: { revalidate: 900 } });
  if (!res.ok) throw new Error(res.status === 404 ? "No FPL team with that ID." : `FPL is not answering (${res.status}). Try again in a minute.`);
  return res.json() as Promise<T>;
}

/** Rate any FPL team by its public ID. Throws an Error with a readable message on failure. */
export async function rateTeam(entry: number): Promise<Rating> {
  type Entry = { name: string; current_event: number | null };
  type Picks = { picks: { element: number }[]; entry_history: { bank: number; value: number } };
  const e = await fpl<Entry>(`entry/${entry}/`);
  if (!e.current_event) throw new Error("This team hasn't played a gameweek yet.");
  const [pk, { players }] = await Promise.all([fpl<Picks>(`entry/${entry}/event/${e.current_event}/picks/`), loadCompare()]);
  const all = players.map(slim);
  const byId = new Map(all.map((p) => [p.id, p]));
  const squad = pk.picks.map((p) => byId.get(p.element)).filter(Boolean) as RatedPlayer[];
  if (squad.length < 15) throw new Error("Couldn't read this squad. Try again after the next data refresh.");
  const bank = pk.entry_history.bank / 10;
  const value = pk.entry_history.value / 10;

  const mine = bestXi(squad);
  const xiIds = new Set(mine.xi.map((p) => p.id));
  const bench = squad.filter((p) => !xiIds.has(p.id));
  const benchCost = bench.reduce((s, p) => s + p.price, 0);
  const best = bestAffordableXi(all, value + bank - benchCost);
  const score = best > 0 ? Math.max(1, Math.min(99, Math.round((100 * mine.total) / best))) : 0;
  const captain = mine.xi.reduce<RatedPlayer | null>((c, p) => (!c || p.xp5 > c.xp5 ? p : c), null);

  const owned = new Set(squad.map((p) => p.id));
  const clubCount = new Map<string, number>();
  for (const p of squad) clubCount.set(p.team, (clubCount.get(p.team) ?? 0) + 1);
  const upgrades: Upgrade[] = [];
  // Gain = how much the squad's best XI + captain improves, so a backup keeper's upgrade counts for little.
  for (const out of squad) {
    const cands = all
      .filter((p) => p.pos === out.pos && !owned.has(p.id) && p.price <= out.price + bank + 1e-9
        && (p.team === out.team || (clubCount.get(p.team) ?? 0) < 3))
      .sort((a, b) => b.xp5 - a.xp5)
      .slice(0, 5);
    const tried = cands.map((c) => {
      const after = bestXi(squad.map((p) => (p.id === out.id ? c : p)));
      return { p: c, gain: after.total - mine.total, xi: after.xi };
    }).sort((a, b) => b.gain - a.gain);
    const pick = tried[0];
    if (!pick || pick.gain <= 0.5) continue;
    const xiAfter = new Set(pick.xi.map((p) => p.id));
    upgrades.push({
      out, in: pick.p, gain: pick.gain,
      outStarts: xiIds.has(out.id),
      added: pick.xi.filter((p) => !xiIds.has(p.id) && p.id !== pick.p.id),
      dropped: mine.xi.filter((p) => !xiAfter.has(p.id) && p.id !== out.id),
      capGain: Math.max(...pick.xi.map((p) => p.xp5)) - (captain?.xp5 ?? 0),
      betterAtPrice: all.filter((p) => p.pos === out.pos && p.price <= out.price + 1e-9 && p.xp5 > out.xp5).length,
      next: tried[1] && tried[1].gain > 0 ? { p: tried[1].p, gain: tried[1].gain } : null,
    });
  }
  upgrades.sort((a, b) => b.gain - a.gain);
  // One suggestion per incoming player.
  const seen = new Set<number>();
  const top = upgrades.filter((u) => (seen.has(u.in.id) ? false : (seen.add(u.in.id), true))).slice(0, 3);

  return {
    entry, teamName: e.name, gw: e.current_event, // team name only: the manager's name isn't shown on shareable pages
    score, tier: tierFor(score), yours: mine.total, best,
    xi: POS.flatMap((pos) => mine.xi.filter((p) => p.pos === pos)), bench, captain,
    upgrades: top, bank, value, horizon: 5,
  };
}
