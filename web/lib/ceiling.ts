import { createSupabaseServerClient, MODEL_VERSION } from "@/lib/supabase";

// Players → Ceiling: players ranked by how high they can score, in one gameweek or over the next 3, 5, 7 or 8.
//
// Ceiling = the most points he has at least a 1 in 10 chance of reaching over the whole period.
// Each projection stores his chance of 1+, 2+ … 20+ points (range.p_ge, worker outcomes.py). That gives a full score
// distribution per gameweek; a longer period combines the weeks (a convolution, weeks independent), then reads the
// 10% point. Weekly ceilings are never added up: good weeks don't all land together.
// Checked on 2023/24–2026/27 to GW15 (the 60 best-projected players, each week's own forecast): real scores beat the
// ceiling 10–14% of the time at every length; added-up weekly ceilings were beaten 0–3% of the time.

export const SPANS = [3, 5, 7, 8] as const;
export const WEEKS = 8;
const CHANCE = 0.1;
const GE_MAX = 20;
const KEEP = 30; // players kept per position and period

export type CeilingFixture = { gw: number; opp: string; fdr: number | null };
export type CeilingScore = { ceil: number; xp: number; haul: number }; // ceil: one decimal for ranking, shown rounded down
export type CeilingPlayer = {
  id: number; name: string; team: string; pos: string; price: number; own: number; status: string;
  fixtures: CeilingFixture[]; scores: Record<string, CeilingScore>; // key: "g16" = GW16, "n5" = next 5
};

/** Chance of scoring exactly 0, 1, 2 … points, from the chances of 1+ … 20+. 20+ sits where it keeps his average. */
export function scoreChances(pGe: number[] | null | undefined, xp: number): number[] {
  const ge = [1];
  for (let k = 1; k <= GE_MAX; k++) ge.push(Math.min(ge[k - 1], Math.max(0, Number(pGe?.[k - 1] ?? 0))));
  const p20 = ge[GE_MAX];
  const extra = p20 > 0 ? Math.round(Math.min(8, Math.max(0, (xp - ge.slice(1).reduce((a, b) => a + b, 0)) / p20))) : 0;
  const out = new Array(GE_MAX + extra + 1).fill(0);
  for (let k = 0; k < GE_MAX; k++) out[k] = ge[k] - ge[k + 1];
  out[GE_MAX + extra] += p20;
  return out;
}

/** Score chances over two periods together. */
export function combine(a: number[], b: number[]): number[] {
  const out = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) if (a[i]) for (let j = 0; j < b.length; j++) out[i + j] += a[i] * b[j];
  return out;
}

/** The points he reaches with a 1 in 10 chance; the decimals (how close he is to one more) only break ties. */
export function ceilingOf(p: number[]): number {
  let above = 0; // chance of more than k
  for (let k = p.length - 1; k >= 0; k--) {
    const at = above + p[k];
    if (at >= CHANCE - 1e-9) return k + Math.min(0.99, Math.max(0, (at - CHANCE) / p[k]));
    above = at;
  }
  return 0;
}

type Row = { player_id: number; gw: number; x_pts: number | null; range: { p_ge?: number[]; p_haul?: number } | null };

export async function loadCeiling(): Promise<{ players: CeilingPlayer[]; nextGw: number | null; gws: number[] }> {
  const sb = createSupabaseServerClient();
  const { data: first } = await sb.from("projections").select("gw").eq("model_version", MODEL_VERSION).order("gw").limit(1);
  const nextGw = (first?.[0]?.gw as number | undefined) ?? null;
  if (nextGw == null) return { players: [], nextGw: null, gws: [] };
  const gws = Array.from({ length: WEEKS }, (_, i) => nextGw + i).filter((g) => g <= 38);

  const rowsP = (async () => {
    const all: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("projections").select("player_id, gw, x_pts, range:components->range")
        .eq("model_version", MODEL_VERSION).gte("gw", nextGw).lt("gw", nextGw + WEEKS).gte("x_pts", 1)
        .order("player_id").order("gw").range(from, from + 999);
      if (error) throw new Error(error.message); // keep the last good page rather than cache a partial list
      all.push(...((data ?? []) as unknown as Row[]));
      if ((data ?? []).length < 1000) return all;
    }
  })();
  const [rows, pl, tm, fx] = await Promise.all([
    rowsP,
    sb.from("players").select("fpl_id, web_name, team_id, position, now_cost, selected_by_percent, status"),
    sb.from("teams").select("fpl_id, short_name"),
    sb.from("fixtures").select("gw, team_h, team_a, custom_fdr_h, custom_fdr_a").in("gw", gws).order("kickoff_time"),
  ]);
  const short = new Map((tm.data ?? []).map((t) => [t.fpl_id as number, t.short_name as string]));
  const by = new Map<number, Map<number, Row>>();
  for (const r of rows) (by.get(r.player_id) ?? by.set(r.player_id, new Map()).get(r.player_id)!).set(r.gw, r);

  const players = (pl.data ?? []).flatMap((p): CeilingPlayer[] => {
    const mine = by.get(p.fpl_id as number);
    if (!mine || p.status === "u") return [];
    const scores: Record<string, CeilingScore> = {};
    let dist = [1], xp = 0, noHaul = 1;
    gws.forEach((gw, i) => {
      const r = mine.get(gw); // no row = no game, or under 1 expected point
      const x = Number(r?.x_pts ?? 0), haul = Number(r?.range?.p_haul ?? 0);
      const d = r?.range ? scoreChances(r.range.p_ge, x) : [1];
      scores[`g${gw}`] = { ceil: ceilingOf(d), xp: x, haul };
      dist = combine(dist, d); xp += x; noHaul *= 1 - haul;
      if ((SPANS as readonly number[]).includes(i + 1)) scores[`n${i + 1}`] = { ceil: ceilingOf(dist), xp, haul: 1 - noHaul };
    });
    const t = p.team_id as number;
    return [{
      id: p.fpl_id as number, name: p.web_name as string, team: short.get(t) ?? "?", pos: p.position as string,
      price: Number(p.now_cost ?? 0) / 10, own: Number(p.selected_by_percent ?? 0), status: (p.status as string) ?? "a", scores,
      fixtures: (fx.data ?? []).flatMap((f) => f.team_h === t
        ? [{ gw: f.gw as number, opp: `${short.get(f.team_a as number) ?? "?"} (H)`, fdr: f.custom_fdr_h as number | null }]
        : f.team_a === t ? [{ gw: f.gw as number, opp: `${short.get(f.team_h as number) ?? "?"} (A)`, fdr: f.custom_fdr_a as number | null }] : []),
    }];
  });

  // Send only players who make the top of some list.
  const keep = new Set<number>();
  for (const key of Object.keys(players[0]?.scores ?? {}))
    for (const pos of ["GK", "DEF", "MID", "FWD"])
      players.filter((p) => p.pos === pos).sort((a, b) => b.scores[key].ceil - a.scores[key].ceil).slice(0, KEEP).forEach((p) => keep.add(p.id));
  return { players: players.filter((p) => keep.has(p.id)), nextGw, gws };
}
