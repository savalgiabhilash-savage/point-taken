// One chip verdict for every screen (Optimizer, Chips, This week, assistant). The worker plans chips together
// with the transfers (optimize.py _plan_chips); several can be planned, each in its own week.
export type ChipStatus = "now" | "planned" | "hold" | "used";

export type ChipVerdictInput = {
  chip: string;
  gw: number;
  available: boolean;
  plan_gw?: number | null;
  play_now?: boolean;
  threshold?: number; // what it's worth saving for; 0 once its last week is in view
  gain?: number;
  half?: number;
  opens?: number; // next half's set: the gameweek it opens
  full?: boolean; // next half's set, checked in every week it can be played
  options?: { gw: number; weeks?: number[]; case?: { early?: boolean } }[];
};

export function chipStatus(c: ChipVerdictInput): ChipStatus {
  if (!c.available) return "used";
  if (c.play_now) return "now";
  return c.plan_gw ? "planned" : "hold";
}

/** Fewer projected points than this over playing normally is too close to call, so no week is named. */
export const WORTH = 1;
const pts = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)} pts`;

/** One verdict for a chip and the week behind it, always read together: what to do, then the best week and its gain.
 *  none = no week is worth it, so no week is named. */
export function chipVerdict(c: ChipVerdictInput): { call: string; week: string; none: boolean } {
  const s = chipStatus(c), last = c.half === 2 ? 38 : 19, gain = c.gain ?? 0;
  const best = c.options?.find((o) => o.gw === c.gw), end = c.options?.[c.options.length - 1]?.gw;
  if (s === "used") return { call: "Used", week: "", none: false };
  if (s === "now") return { call: `Play it in GW${c.gw}`, week: pts(gain), none: false };
  if (s === "planned") return { call: `Planned for GW${c.plan_gw}`, week: pts(gain), none: false };
  if (best?.case?.early) return { call: "Too early to pick a week", week: "", none: false };
  if (gain < WORTH) return { call: "No week worth it", week: `checked to GW${end ?? last}`, none: true };
  // The last week it can be played is in view, so the best week is the one to aim for.
  if (c.full || (best?.weeks && c.gw !== c.options?.[0]?.gw)) return { call: `Save it for GW${c.gw}`, week: `${pts(gain)} · best to GW${last}`, none: false };
  return { call: "Keep for later", week: `${pts(gain)} · best so far GW${c.gw}`, none: false };
}

/** The verdict on one line. */
export function chipStatusLabel(c: ChipVerdictInput): string {
  const v = chipVerdict(c);
  return v.week ? `${v.call} · ${v.week}` : v.call;
}
