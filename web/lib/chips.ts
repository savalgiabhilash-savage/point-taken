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
  options?: { gw: number; gain?: number; weeks?: number[]; case?: { early?: boolean } }[];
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

/** Why playing `chip` in `gw` goes against the plan, or null when the plan agrees (or has no figure for that week).
 *  played = the user has already activated it, so the saved plan is built around it and only its numbers can object. */
export function chipWarning(chips: ChipVerdictInput[], chip: string, gw: number, played = false): string | null {
  const c = chips.find((x) => x.chip === chip && x.available && x.options?.some((o) => o.gw === gw));
  const gain = c?.options?.find((o) => o.gw === gw)?.gain;
  if (!c || gain == null || (c.play_now && !played)) return null;
  const num = Math.abs(gain).toFixed(1), last = c.half === 2 ? 38 : 19;
  const over = chip === "Wildcard" ? "your normal transfers" : "playing normally";
  // Wildcard weeks cover different lengths of the plan, so only its planned week is compared.
  const later = (c.options ?? []).filter((o) => o.gw > gw && (chip !== "Wildcard" || o.gw === c.plan_gw))
    .reduce<{ gw: number; gain?: number } | null>((a, o) => ((o.gain ?? 0) > (a?.gain ?? gain) ? o : a), null);
  const better = later && (later.gain ?? 0) >= WORTH && (later.gain ?? 0) - gain >= WORTH ? ` GW${later.gw} looks better (${pts(later.gain ?? 0)}).` : "";
  const expires = gw === last ? ` It expires after this gameweek, but an unused chip costs nothing.` : ` You can still play it up to GW${last}.`;
  if (Number(num) === 0) return `It's expected to gain nothing over ${over}.${better || expires}`;
  if (gain < 0) return `It's expected to lose ${num} points against ${over}.${better || expires}`;
  if (gain < WORTH) return `It's expected to gain only ${num} points over ${over}, too close to call.${better || (gw === last ? "" : expires)}`;
  if (better) return `It's expected to gain ${num} points now.${better}`;
  if (played) return null;
  const now = chips.find((x) => x.play_now);
  if (now) return `Your plan plays ${now.chip} this gameweek, and only one chip can be used at a time.`;
  if (c.plan_gw) return `It's expected to gain ${num} points now, but your plan is better overall with it in GW${c.plan_gw}.`;
  if (gain < (c.threshold ?? 0)) return `It's expected to gain ${num} points now, below the ${c.threshold!.toFixed(1)} it's worth keeping it for.`;
  return `It's expected to gain ${num} points now, but that doesn't raise your plan's total once your transfers and other chips are counted.`;
}

/** The verdict on one line. */
export function chipStatusLabel(c: ChipVerdictInput): string {
  const v = chipVerdict(c);
  return v.week ? `${v.call} · ${v.week}` : v.call;
}
