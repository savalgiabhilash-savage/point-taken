// The best XI's value from a 15-man squad: every legal formation, captain counted twice. Pure (no server code), so the
// gap check in the browser can price a set of ticked moves together (lib/rate.ts uses the same).
export const FORMATIONS = [[3, 4, 3], [3, 5, 2], [4, 4, 2], [4, 3, 3], [4, 5, 1], [5, 3, 2], [5, 4, 1], [5, 2, 3]] as const;

export function bestXi<T extends { pos: string; xp5: number }>(pool: T[]): { xi: T[]; total: number } {
  const by = (pos: string) => pool.filter((p) => p.pos === pos).sort((a, b) => b.xp5 - a.xp5);
  let best = { xi: [] as T[], total: -1 };
  for (const [d, m, f] of FORMATIONS) {
    const xi = [...by("GK").slice(0, 1), ...by("DEF").slice(0, d), ...by("MID").slice(0, m), ...by("FWD").slice(0, f)];
    if (xi.length !== 11) continue;
    const total = xi.reduce((s, p) => s + p.xp5, 0) + Math.max(...xi.map((p) => p.xp5));
    if (total > best.total) best = { xi, total };
  }
  return best;
}
