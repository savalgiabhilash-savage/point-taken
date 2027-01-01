import type { ComparePlayer } from "@/lib/compare";
import { effectiveState } from "@/lib/my-state";
import { bestXi, type RatedPlayer } from "@/lib/rate";
import type { RivalRow } from "@/lib/rivals";

// Rivals → "How to move up": what to do to pass one chosen manager (by default the one directly above you).
// Points first, like the optimizer: your plan's own moves come first, and an extra idea is listed only when it adds
// projected points by itself. Who owns a player decides how much it moves your rank, never whether it's a good move.

const IDEA_MIN = 0.5; // projected points a swap must add to your best XI + captain
const MIN_START = 0.6;

export type MyPlan = {
  gw: number; // the GW the plan starts at
  squad: { id: number; start: boolean; cap: boolean }[]; // the team fielded that GW (your Free Hit team if one is active)
  owned: number[]; // the 15 you own
  sell: Record<string, number>; bank: number; // tenths of £m
  freeHit: boolean;
  moves: { gw: number; out: string[]; in: { id: number; name: string }[]; chip: string | null }[];
};
export type RoutePlayer = { id: number; name: string; team: string; pos: string; xp1: number; xp5: number };
export type RouteIdea = { out: RoutePlayer; in: RoutePlayer; gain: number; owners: number; targetHas: boolean };
export type Route = {
  target: RivalRow; ahead: boolean; // ahead = you're above the target
  rivals: number; beat: number; beatPlus1: number; perGw: number;
  meNext: number; themNext: number;
  theirs: RoutePlayer[]; yours: RoutePlayer[]; shared: number;
  captain: { mine: RoutePlayer; same: number; targetLikely: RoutePlayer; alt: (RoutePlayer & { cost: number; same: number }) | null } | null;
  moves: { gw: number; out: string; in: string; owners: number; targetHas: boolean }[];
  ideas: RouteIdea[]; ideasFrom: number; ideasGws: number;
  myChips: string[]; theirChips: string[];
};

export function planRoute(a: {
  players: ComparePlayer[]; nextGw: number; gwsLeft: number; plan: MyPlan | null; rows: RivalRow[]; me: RivalRow; target: RivalRow;
  mySquad: number[]; targetSquad: number[]; rivalSquads: number[][]; beat: number; beatPlus1: number;
}): Route {
  const by = new Map(a.players.map((p) => [p.id, p]));
  const slim = (p: ComparePlayer): RoutePlayer => ({ id: p.id, name: p.name, team: p.team, pos: p.pos, xp1: p.xp1, xp5: p.xp5 });
  const get = (ids: number[]) => ids.map((id) => by.get(id)).filter(Boolean) as ComparePlayer[];
  const owners = (id: number) => a.rivalSquads.filter((s) => s.includes(id)).length;
  const n = a.rivalSquads.length;
  // bestXi ranks on xp5, so hand it whichever number this question is about.
  const rated = (p: ComparePlayer, v: number): RatedPlayer => ({ id: p.id, name: p.name, team: p.team, pos: p.pos, price: p.price, xp5: v, photo: null });
  const xiNext = (ids: number[]) => Math.max(0, bestXi(get(ids).map((p) => rated(p, p.xp1))).total);

  const plan = a.plan?.gw === a.nextGw ? a.plan : null;
  const owned = plan?.owned.length === 15 ? plan.owned : a.mySquad;
  const fielded = plan ? plan.squad.map((p) => p.id) : a.mySquad;
  const meNext = plan
    ? plan.squad.reduce((s, p) => s + (p.start ? (by.get(p.id)?.xp1 ?? 0) * (p.cap ? 2 : 1) : 0), 0)
    : xiNext(a.mySquad);

  // Who differs, over the next 5 GWs. Uses the team you own: a Free Hit team is gone after one week.
  const mineSet = new Set(owned), theirSet = new Set(a.targetSquad);
  const only = (ids: number[], other: Set<number>) => get(ids.filter((id) => !other.has(id))).sort((x, y) => y.xp5 - x.xp5).slice(0, 6).map(slim);

  // Captain: each rival's likely pick is the highest projection in his 15.
  const likely = (ids: number[]) => get(ids).reduce<ComparePlayer | null>((b, p) => (!b || p.xp1 > b.xp1 ? p : b), null);
  const caps = a.rivalSquads.map((s) => likely(s)?.id);
  const capOf = (id: number) => caps.filter((c) => c === id).length;
  const myCap = by.get(plan?.squad.find((p) => p.cap)?.id ?? likely(fielded)?.id ?? -1);
  const targetLikely = likely(a.targetSquad);
  let captain: Route["captain"] = null;
  if (myCap && targetLikely) {
    const alt = get(fielded).filter((p) => p.id !== myCap.id && capOf(p.id) < capOf(myCap.id)).sort((x, y) => y.xp1 - x.xp1)[0];
    captain = {
      mine: slim(myCap), same: capOf(myCap.id), targetLikely: slim(targetLikely),
      alt: alt ? { ...slim(alt), cost: Math.max(0, myCap.xp1 - alt.xp1), same: capOf(alt.id) } : null,
    };
  }

  // Your plan's coming moves, with how many rivals already have each player.
  const moves = (plan?.moves ?? []).flatMap((m) => m.in.map((p, k) => ({
    gw: m.gw, out: m.out[k] ?? "", in: p.name, owners: owners(p.id), targetHas: theirSet.has(p.id),
  }))).slice(0, 3);

  // Extra ideas: single swaps that raise your own best XI + captain. Chasing → players few rivals own; leading →
  // players most rivals own, which take away their chance to gain on you. With a Free Hit on, they count from next week.
  const ahead = a.me.total > a.target.total || (a.me.total === a.target.total && a.me.rank < a.target.rank);
  const later = !!plan?.freeHit;
  const v = (p: ComparePlayer) => p.xp5 - (later ? p.xp1 : 0);
  const squad = get(owned);
  const base = squad.length === 15 ? bestXi(squad.map((p) => rated(p, v(p)))).total : Infinity;
  const club = new Map<string, number>();
  for (const p of squad) club.set(p.team, (club.get(p.team) ?? 0) + 1);
  const planned = new Set((plan?.moves ?? []).flatMap((m) => m.in.map((p) => p.id)));
  const found: RouteIdea[] = [];
  for (const out of squad) {
    const money = (plan ? ((plan.sell[String(out.id)] ?? out.price * 10) + plan.bank) / 10 : out.price) + 1e-9;
    const cands = a.players.filter((p) => p.pos === out.pos && !mineSet.has(p.id) && !planned.has(p.id) && p.status === "a" && p.start >= MIN_START
      && p.price <= money && (p.team === out.team || (club.get(p.team) ?? 0) < 3)
      && (ahead ? owners(p.id) >= n / 2 : owners(p.id) <= n / 3)).sort((x, y) => v(y) - v(x)).slice(0, 5);
    for (const c of cands) {
      const gain = bestXi(squad.map((p) => (p.id === out.id ? rated(c, v(c)) : rated(p, v(p))))).total - base;
      if (gain >= IDEA_MIN) found.push({ out: slim(out), in: slim(c), gain, owners: owners(c.id), targetHas: theirSet.has(c.id) });
    }
  }
  const ideas: RouteIdea[] = [];
  for (const f of found.sort((x, y) => y.gain - x.gain)) {
    if (ideas.length < 3 && !ideas.some((i) => i.in.id === f.in.id || i.out.id === f.out.id)) ideas.push(f);
  }

  return {
    target: a.target, ahead, rivals: n, beat: a.beat, beatPlus1: a.beatPlus1,
    perGw: a.gwsLeft ? Math.abs(a.target.total - a.me.total) / a.gwsLeft : 0,
    meNext, themNext: xiNext(a.targetSquad),
    theirs: only(a.targetSquad, mineSet), yours: only(owned, theirSet), shared: owned.filter((id) => theirSet.has(id)).length,
    captain, moves, ideas, ideasFrom: later ? a.nextGw + 1 : a.nextGw, ideasGws: later ? 4 : 5,
    myChips: a.me.chipsLeft, theirChips: a.target.chipsLeft,
  };
}

/** A saved optimizer run as the plan the Rivals page needs. */
export function planOf(run: {
  gw: number; suggested_squad: { fpl_id: number; is_start: boolean; is_captain: boolean }[] | null;
  transfers: { based_on?: number[]; sell?: Record<string, number>;
    confirmed?: { in: { fpl_id: number }[]; out: { fpl_id: number }[]; bank?: number | null; ft?: number | null } | null;
    path?: { gw: number; chip?: string | null; out: { web_name: string; position?: string }[]; in: { fpl_id: number; web_name: string; position?: string }[] }[] } | null;
} | null | undefined, bank: number | null): MyPlan | null {
  const t = run?.transfers;
  if (!run?.suggested_squad?.length || !t?.path) return null;
  // The squad you own and your bank: FPL's (based_on) after any transfers you said you've made (lib/my-state.ts).
  const eff = effectiveState({ squad: t.based_on ?? [], bank, ft: null }, t.confirmed, t.sell ?? {});
  const owned = eff.squad;
  // Each player in is listed against a player out of the same position (audit 1 Jan: list order gave DEF -> GK).
  const outFor = (s: { out: { web_name: string; position?: string }[]; in: { position?: string }[] }) => {
    const left = [...s.out];
    return s.in.map((p) => {
      const k = left.findIndex((o) => o.position === p.position);
      return (left.splice(k >= 0 ? k : 0, 1)[0]?.web_name) ?? "";
    });
  };
  return {
    gw: run.gw, bank: eff.bank ?? 0, owned, sell: t.sell ?? {},
    squad: run.suggested_squad.map((p) => ({ id: p.fpl_id, start: p.is_start, cap: p.is_captain })),
    freeHit: t.path[0]?.gw === run.gw && t.path[0]?.chip === "Free Hit",
    moves: t.path.filter((s) => s.in.length).map((s) => ({
      gw: s.gw, chip: s.chip ?? null, out: outFor(s), in: s.in.map((p) => ({ id: p.fpl_id, name: p.web_name })) })),
  };
}
