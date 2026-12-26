// The team total shown on every pitch: XI + captain (doubled, or tripled with Triple Captain), plus the bench with
// Bench Boost, minus hits.
type P = { is_captain: boolean; is_vice_captain?: boolean; xp_next: number | null };

export function pitchTotal(xi: P[], bench: P[], chip?: string | null, hits = 0): number {
  const pts = (p: P) => p.xp_next ?? 0;
  const cap = chip === "3xc" ? 3 : 2;
  // A captain with no fixture (projected 0) passes the armband to the vice, as FPL does.
  const c = xi.find((p) => p.is_captain);
  const armband = c && !pts(c) ? xi.find((p) => p.is_vice_captain) ?? c : c;
  return xi.reduce((s, p) => s + pts(p) * (p === armband ? cap : 1), 0) + (chip === "bboost" ? bench.reduce((s, p) => s + pts(p), 0) : 0) - hits * 4;
}

/** What the total counts, in a few words. */
export function totalNote(chip?: string | null, hits = 0): string {
  return `XI + captain ×${chip === "3xc" ? 3 : 2}${chip === "bboost" ? " + bench" : ""}${hits ? ` − ${hits * 4} hit` : ""}`;
}
