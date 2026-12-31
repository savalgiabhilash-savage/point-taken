// Benching risk (R4, 2026-12-31): a warning with its reason, from numbers the model stored on the projection.
// Shown on the pitch (amber "R" tag + pop-up line) and in the optimizer's risk lines. FPL injury / doubt flags
// already colour the name bar, so flagged players are left to that.

export type BenchRisk = { pStart: number; reason: string };

type Components = {
  p_start?: number | null;
  lineup?: [boolean, number] | null; // named in a predicted XI?, source confidence
  why?: { last_game?: string | null; last_mins?: number | null } | null;
} | null | undefined;

const RISK_BELOW = 0.75;      // start chance under this is a warning on its own
const LAST_GAME_BELOW = 0.9;  // after an early sub-off or an unused game, warn up to this start chance

export function benchRisk(c: Components, status: string | null | undefined): BenchRisk | null {
  const p = c?.p_start;
  if (p == null || (status && status !== "a")) return null;
  const last = c?.why?.last_game ?? null;
  const flaggedLast = last === "early" || last === "none";
  if (p >= RISK_BELOW && !(flaggedLast && p < LAST_GAME_BELOW)) return null;
  const mins = c?.why?.last_mins;
  const why =
    c?.lineup && c.lineup[0] === false ? "left out of predicted line-ups"
    : last === "early" ? `taken off after ${mins ?? "under 60"} min last game`
    : last === "none" ? "unused last game"
    : last === "sub" ? "came off the bench last game"
    : "not a regular starter lately";
  return { pStart: p, reason: `Benching risk: ${Math.round(p * 100)}% to start, ${why}` };
}
