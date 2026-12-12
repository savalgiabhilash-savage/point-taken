import { loadCompare, type ComparePlayer, type Fixture } from "@/lib/compare";

// Live data for the landing page's showcase: this week's top player cards, the clubs with the easiest next
// fixtures and the best low-owned picks. Same numbers as /compare, /fixtures and /differentials. If the load
// fails the landing page simply leaves these sections out.

export type TickerRow = { team: string; fixtures: Fixture[]; avg: number };
export type Diff = { id: number; name: string; team: string; pos: string; price: number; own: number; xp5: number };
export type Showcase = { cards: ComparePlayer[]; pair: [ComparePlayer, ComparePlayer]; ticker: TickerRow[]; diffs: Diff[]; gws: number[] };

export async function loadShowcase(): Promise<Showcase | null> {
  try {
    const { players, gws } = await loadCompare(); // sorted by next-5 projected points
    if (players.length < 3) return null;

    const byTeam = new Map<string, Fixture[]>();
    for (const p of players) if (!byTeam.has(p.team)) byTeam.set(p.team, p.fixtures.slice(0, 5));
    const ticker = [...byTeam.entries()]
      .map(([team, fixtures]) => {
        const f = fixtures.filter((x) => x.fdr != null);
        return { team, fixtures, avg: f.length ? f.reduce((s, x) => s + (x.fdr as number), 0) / f.length : 9 };
      })
      .filter((r) => r.fixtures.length)
      .sort((a, b) => a.avg - b.avg)
      .slice(0, 6);

    const diffs = players
      .filter((p) => p.own < 10 && p.status === "a")
      .slice(0, 5)
      .map((p) => ({ id: p.id, name: p.name, team: p.team, pos: p.pos, price: p.price, own: p.own, xp5: p.xp5 }));

    // Side by side: the top player and the best other player in the same position.
    const top = players[0];
    const rival = players.find((p) => p.id !== top.id && p.pos === top.pos) ?? players[1];
    return { cards: players.slice(0, 3), pair: [top, rival], ticker, diffs, gws };
  } catch {
    return null;
  }
}
