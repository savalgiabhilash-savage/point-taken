import type { KeyPlayer } from "@/lib/rivals";

export type LeagueSwing = { id: number; name: string; team: string; total: number; leagues: { name: string; impact: number }[] };

/** Each player's swing in every chosen league, put on the side (helps / hurts) of the leagues' sum, biggest first. */
export function combineSwings(leagues: { name: string; swings: KeyPlayer[] }[], top = 3): { helps: LeagueSwing[]; hurts: LeagueSwing[] } {
  const by = new Map<number, LeagueSwing>();
  for (const l of leagues) for (const p of l.swings) {
    const s = by.get(p.id) ?? { id: p.id, name: p.name, team: p.team, total: 0, leagues: [] };
    s.total += p.impact;
    s.leagues.push({ name: l.name, impact: p.impact });
    by.set(p.id, s);
  }
  const all = [...by.values()];
  return {
    helps: all.filter((p) => p.total > 0).sort((a, b) => b.total - a.total).slice(0, top),
    hurts: all.filter((p) => p.total < 0).sort((a, b) => a.total - b.total).slice(0, top),
  };
}
