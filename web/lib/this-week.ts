import { chipStatus } from "@/lib/chips";
import { chipBriefs, type ChipBrief, type ChipPlan } from "@/lib/chip-brief";
import type { SupabaseClient } from "@supabase/supabase-js";

// The "This week" card on My Team: everything to set before the next deadline, from the user's latest
// optimizer plan (optimizer_runs): this GW's transfers (path[0]), captain / vice / bench order from the
// planned squad, and a chip only when the chip plan plays it this GW.

type Move = { fpl_id: number; web_name: string; position: string; team_short: string };
type SquadP = Move & { is_start: boolean; is_captain: boolean; is_vice?: boolean; bench_order?: number };
type Step = { gw: number; in: Move[]; out: Move[]; num: number; hits: number; free: number; net?: number; chip?: string | null };
type Chip = { chip: string; gw: number; gain: number; available: boolean; plan_gw?: number | null; play_now?: boolean; options?: { gw: number; in?: Move[]; out?: Move[] }[] };

/** What the plan asks for this GW, as one string: confirmed in FPL when it equals user_metadata.fpl_done.
 *  Same format as worker notify.py plan_sig. */
export function planSig(gw: number, step: Step | null, captain: number | null | undefined): string {
  const ids = (m: Move[] | undefined) => (m ?? []).map((p) => p.fpl_id).sort((a, b) => a - b).join(",");
  return `${gw}|${ids(step?.in)}|${ids(step?.out)}|${step?.chip ?? ""}|${captain ?? ""}`;
}

export type ThisWeek = {
  gw: number;
  sig: string;
  deadline: string | null;
  swaps: { out: string; in: string | null }[];
  hits: number;
  freeAfter: number | null; // free transfers banked for next GW when rolling
  net: number | null;
  captain: string | null;
  vice: string | null;
  bench: string[];
  chip: { name: string; gain: number; chosen: boolean } | null; // chosen = the user's pick on Transfers
  chipNext: { name: string; gw: number } | null; // the next planned chip when none is played this GW
  chipCase: ChipBrief | null; // the short case for the chip that matters most now (null on older plans)
  chipsUsed: boolean; // every chip of this half has been played
  stale: boolean; // the squad changed since this plan was made
  planTime: string | null;
  model: string | null; // the Lab model the plan was made with (null = Point Taken's)
  sell: Record<string, number>; // selling prices (tenths of £m) from the plan, for moves already made
};

const label = (m: Move) => `${m.web_name} (${m.team_short})`;

/** Pair each player out with a player in of the same position (FPL swaps like for like). */
function pairUp(out: Move[], inn: Move[]) {
  const left = [...inn];
  return out.map((o) => {
    const i = left.findIndex((x) => x.position === o.position);
    const match = i >= 0 ? left.splice(i, 1)[0] : left.shift() ?? null;
    return { out: label(o), in: match ? label(match) : null };
  });
}

export async function loadThisWeek(sb: SupabaseClient, userId: string, currentIds: number[]): Promise<ThisWeek | null> {
  const { data: runs } = await sb
    .from("optimizer_runs")
    .select("gw, suggested_squad, transfers, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1);
  const run = runs?.[0];
  if (!run) return null;
  const t = (run.transfers ?? {}) as { sell?: Record<string, number>; path?: Step[]; chips?: Chip[]; based_on?: number[]; chip_played?: string | null; model?: string | null;
    confirmed?: { in: Move[]; out: Move[]; hits: number } | null };
  // Moves the user already made in FPL this GW (worker optimize._confirmed) count as part of this GW's plan, so the
  // card, its signature and the reminders agree with what was confirmed.
  const raw = t.path?.[0] ?? null;
  const done = t.confirmed;
  const step: Step | null = raw && done?.in?.length
    ? { ...raw, in: [...done.in, ...raw.in], out: [...done.out, ...raw.out], num: raw.num + done.in.length, hits: raw.hits + (done.hits ?? 0) }
    : raw;
  const gw = step?.gw ?? (run.gw as number);
  const squad = (run.suggested_squad ?? []) as SquadP[];

  const { data: dl } = await sb.from("gw_deadlines").select("deadline").eq("gw", gw).maybeSingle();

  // The chip plan's verdict (lib/chips.ts), the same on every screen: play it only when its week is this GW.
  const play = (t.chips ?? []).find((c) => chipStatus(c) === "now" && c.gw === gw);
  const next = (t.chips ?? [])
    .filter((c) => chipStatus(c) === "planned" && c.plan_gw)
    .sort((a, b) => a.plan_gw! - b.plan_gw!)[0];

  const basedOn = [...(t.based_on ?? [])].sort((a, b) => a - b);
  const cur = [...currentIds].sort((a, b) => a - b);
  const stale = basedOn.length > 0 && cur.length > 0 && (basedOn.length !== cur.length || basedOn.some((id, i) => id !== cur[i]));

  const captain = squad.find((p) => p.is_captain);
  const vice = squad.find((p) => p.is_vice);
  // A Free Hit week has no transfers in the path (the squad reverts next GW): its moves are the Free Hit team's.
  const fh = step?.chip === "Free Hit" ? (t.chips ?? []).find((c) => c.chip === "Free Hit")?.options?.find((o) => o.gw === gw) : undefined;
  const chipWeek = step?.chip === "Wildcard" || step?.chip === "Free Hit";
  const bench = squad
    .filter((p) => !p.is_start)
    .sort((a, b) => (a.bench_order ?? 9) - (b.bench_order ?? 9))
    .map((p) => p.web_name);

  return {
    gw,
    sig: planSig(gw, step, captain?.fpl_id),
    deadline: (dl?.deadline as string | undefined) ?? null,
    swaps: fh?.in?.length ? pairUp(fh.out ?? [], fh.in) : step && step.num > 0 ? pairUp(step.out, step.in) : [],
    hits: step?.hits ?? 0,
    // Wildcard / Free Hit keep your banked free transfers exactly (no +1 that week).
    freeAfter: step && chipWeek ? step.free ?? 0 : step && step.num === 0 ? Math.min(5, (step.free ?? 0) + 1) : null,
    net: done?.in?.length && !raw?.num ? null : step?.net ?? null, // a move already made has no "gain over the plan" left
    captain: captain ? captain.web_name : null,
    vice: vice ? vice.web_name : null,
    bench,
    chip: play ? { name: play.chip, gain: play.gain, chosen: t.chip_played === play.chip } : null,
    chipNext: next ? { name: next.chip, gw: next.plan_gw! } : null,
    chipCase: chipBriefs(t as ChipPlan)[0] ?? null,
    chipsUsed: !!t.chips?.length && t.chips.every((c) => !c.available),
    stale,
    planTime: (run.created_at as string | null) ?? null,
    model: t.model ?? null,
    sell: t.sell ?? {},
  };
}
