// The short version of the chip case (PT-25), for Transfers, This week, Best XI and Ask AI. It picks from the same
// sentences the Chips page shows (lib/chip-case.ts), so no two screens can give different reasons.
import { chipStatus, chipStatusLabel, chipVerdict, type ChipStatus } from "@/lib/chips";
import { NO_RISK, costLines, firmness, partText, reasons, riskLines, weekNote, type ChipEntry, type ChipFixtures } from "@/lib/chip-case";

/** The chip part of a saved plan (optimizer_runs.transfers). */
export type ChipPlan = { chips?: ChipEntry[] | null; chips_next?: ChipEntry[] | null; chip_fixtures?: ChipFixtures | null; chip_played?: string | null };

export type ChipBrief = {
  chip: string; half: number; gw: number; gain: number;
  margin: number; // what it's worth today minus what it's worth saving for (orders the held chips)
  status: ChipStatus;
  verdict: string; // what to do and the best week, on one line (lib/chips.ts)
  none: boolean; // no week is worth it
  opens: number | null; // the next half's set: the gameweek it opens
  active: boolean; // already activated in FPL for this gameweek
  call: string | null; // how firm the call is
  why: string[]; // the main reasons, most important first
  risk: string | null; // the main one; null when nothing specific is flagged
  href: string; // the full case on the Chips page
};

const gwsOf = (fx: ChipFixtures | null) => [...new Set(Object.values(fx ?? {}).flatMap((f) => Object.keys(f).map(Number)))].sort((a, b) => a - b);

/** The week the verdict is about: the planned one, else the best in view. */
const mainOption = (c: ChipEntry) => c.options?.find((o) => o.gw === c.gw) ?? c.options?.[0];

/** null for a used chip, and for plans saved before the case existed. */
export function chipBrief(c: ChipEntry, t: ChipPlan): ChipBrief | null {
  const o = mainOption(c);
  if (!c.available || !o?.case) return null;
  const fx = t.chip_fixtures ?? null;
  const status = chipStatus(c);
  return {
    chip: c.chip, half: c.half ?? 1, gw: o.gw, gain: o.gain, status, verdict: chipStatusLabel(c), none: chipVerdict(c).none,
    margin: (o.counts ?? o.gain) - (c.threshold ?? 0),
    opens: c.opens ?? null,
    active: status === "now" && t.chip_played === c.chip,
    call: c.opens && !c.full ? null : firmness(c), // a next set with few weeks in view: its reasons, not a verdict
    why: chipVerdict(c).none && c.full ? [] : reasons(c, o, fx, gwsOf(fx)).slice(0, 2),
    risk: riskLines(c, o).risks.find((r) => r !== NO_RISK) ?? null,
    href: `/chips?${new URLSearchParams({ chip: c.chip, half: String(c.half ?? 1), gw: String(o.gw) })}`,
  };
}

/** Every chip still to play, the one that matters most first: this gameweek, then planned, held, next half's set. */
export function chipBriefs(t: ChipPlan): ChipBrief[] {
  const rank = (b: ChipBrief) => (b.status === "now" ? 0 : b.opens ? 3 : b.status === "planned" ? 1 : 2);
  return [...(t.chips ?? []), ...(t.chips_next ?? [])]
    .flatMap((c) => chipBrief(c, t) ?? [])
    .sort((a, b) => rank(a) - rank(b) || (a.opens && b.opens ? Number(a.none) - Number(b.none) || a.gw - b.gw : 0) || (a.status === "planned" && b.status === "planned" ? a.gw - b.gw : b.margin - a.margin));
}

/** The full case as plain facts for Ask AI. Without `only`: each chip's main week. With it: that chip, every week. */
export function chipFacts(t: ChipPlan, only?: string) {
  const fx = t.chip_fixtures ?? null, gws = gwsOf(fx);
  return [...(t.chips ?? []), ...(t.chips_next ?? [])].filter((c) => !only || c.chip === only).map((c) => {
    const set = c.half === 2 ? "GW20-38" : "GW1-19";
    if (!c.available) return { chip: c.chip, set, status: "used" };
    const o = mainOption(c);
    const status = chipStatus(c) === "hold" ? chipVerdict(c).call.toLowerCase() : chipStatus(c);
    if (!o?.case) return { chip: c.chip, set, status, note: c.detail };
    const { risks, change } = riskLines(c, o);
    return {
      chip: c.chip, set,
      status: t.chip_played === c.chip && c.play_now ? "in the plan for this gameweek (the user chose it)" : status,
      opens_in_gw: c.opens ?? null,
      week: o.gw, gain_pts: o.gain,
      how_firm: c.pending && !c.full ? null : firmness(c),
      why: reasons(c, o, fx, gws),
      where_the_gain_comes_from: o.case.parts.slice(0, 8).map((p) => {
        const { label, note } = partText(p);
        return `${label}: ${p.pts >= 0 ? "+" : "−"}${Math.abs(p.pts).toFixed(1)}${note ? ` (${note})` : ""}`;
      }),
      cost: costLines(c, o), risks, what_would_change_the_call: change,
      players_in: o.in?.map((p) => p.web_name), players_out: o.out?.map((p) => p.web_name),
      weeks_compared: c.options.map((x) => ({
        gw: x.gw, gain_pts: x.gain, note: weekNote(c.chip, x, fx),
        ...(only && x.gw !== o.gw ? { for_and_against: reasons(c, x, fx, gws) } : {}),
      })),
    };
  });
}
