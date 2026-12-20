// The case behind a chip call (PT-20), in words. Every number comes from the optimizer's own run
// (worker/fpl_worker/chip_case.py: option.case and transfers.chip_fixtures); no AI writes any of it.
import { WORTH, chipStatus } from "@/lib/chips";

export type CasePart = {
  t: "captain" | "bench" | "swap" | "armband" | "week" | "hits" | "follow" | "correction" | "other"; pts: number;
  in?: string; in_club?: string; in_xp?: number; out?: string; out_club?: string; out_xp?: number;
  gw?: number; new?: number; old?: number;
};
export type CaseAlt = { id: number; name: string; club: string; xp: number; alt_id: number; alt: string; alt_club: string; alt_xp: number; give: number };
export type CasePlayer = {
  id: number; name: string; xp: number; start?: number | null; blank?: number | null; haul?: number | null;
  flag?: { status: string; chance: number | null; news: string | null };
};
export type ChipCase = {
  old: number; new: number; parts: CasePart[]; alts: CaseAlt[]; clubs: { club: string; names: string[] }[];
  players: CasePlayer[]; weeks?: number[];
  early?: boolean; // a Wildcard week with too few gameweeks after it in view to judge
  next?: { chip: string; gw: number; gain: number }[]; // chips planned after this Wildcard
};
/** {club: {gw: [[opponent, xG for, xG against, clean-sheet chance], ...]}}; no entry = no game that week. */
export type ChipFixtures = Record<string, Record<string, [string, number, number, number][]>>;

type Card = { fpl_id: number; web_name: string; position: string | null; team_short: string };
type Opt = {
  gw: number; gain: number; counts?: number; case?: ChipCase; weeks?: number[];
  captain?: Card | null; bench?: Card[]; squad?: Card[]; in?: Card[]; out?: Card[];
};
export const NO_RISK = "Nobody it relies on is flagged or likely to be rotated; the projections themselves can still be wrong";

export type ChipEntry = {
  chip: string; detail?: string; gw: number; gain: number; available: boolean; threshold?: number; half?: number; gw_type?: string;
  plan_gw?: number | null; play_now?: boolean; opens?: number; pending?: boolean; full?: boolean; options: Opt[];
};

// How often each chip paid off when played at 125 past deadlines (2023/24 to 2026/27 GW15, worker chip replay 2026-12-20):
// Triple Captain and Bench Boost only add points; Free Hit and Wildcard swap players, so they can lose.
const RECORD: Record<string, string> = {
  "Free Hit": "In 125 past gameweeks replayed, a Free Hit scored less than the normal team 45% of the time",
  Wildcard: "In past seasons replayed, 39% of Wildcards were still behind the normal transfers after 8 gameweeks",
};

const CLOSE = 1; // projected points: a smaller lead than this is called close
const sgn = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const list = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
const top = (rank: number, word: string) =>
  rank === 1 ? `the ${word} of all 20 clubs` : `${rank}${rank === 2 ? "nd" : rank === 3 ? "rd" : "th"} ${word} of 20 clubs`;

const games = (fx: ChipFixtures | null, club: string, gw: number) => fx?.[club]?.[String(gw)] ?? [];
/** A club's week as one number: expected goals (attack) or expected clean sheets (defence), doubles added up. */
export const score = (fx: ChipFixtures | null, club: string, gw: number, defence: boolean) =>
  games(fx, club, gw).reduce((s, g) => s + (defence ? g[3] : g[1]), 0);
export const opponents = (fx: ChipFixtures | null, club: string, gw: number) =>
  games(fx, club, gw).map((g) => g[0]).join(" + ") || "no game";
const versus = (fx: ChipFixtures | null, club: string, gw: number) =>
  games(fx, club, gw).map((g) => (g[0].startsWith("@") ? `away to ${g[0].slice(1)}` : `home to ${g[0]}`)).join(" and ") || "no game";

export type FixtureRow = { club: string; defence: boolean; names: string[]; rank: number; swing: string };

/** The clubs a chip targets, attackers and defenders apart: their rank that week and how their fixtures swing. */
export function fixtureRows(o: Opt, fx: ChipFixtures | null, gws: number[]): FixtureRow[] {
  if (!o.case || !fx) return [];
  const cards = new Map([...(o.squad ?? []), ...(o.bench ?? []), ...(o.captain ? [o.captain] : [])].map((c) => [c.fpl_id, c]));
  const groups = new Map<string, FixtureRow>();
  for (const p of o.case.players) {
    const c = cards.get(p.id);
    if (!c) continue;
    const club = c.team_short, defence = c.position === "GK" || c.position === "DEF", key = `${club}-${defence}`;
    const mine = score(fx, club, o.gw, defence);
    const row = groups.get(key) ?? {
      club, defence, names: [], swing: swing(fx, club, o.gw, defence, gws),
      rank: 1 + Object.keys(fx).filter((x) => score(fx, x, o.gw, defence) > mine + 1e-9).length,
    };
    row.names.push(p.name);
    groups.set(key, row);
  }
  return [...groups.values()].sort((a, b) => b.names.length - a.names.length || a.rank - b.rank);
}

/** Up to 3 gameweeks before against up to 3 from the chip's week on. */
function swing(fx: ChipFixtures, club: string, gw: number, defence: boolean, gws: number[]): string {
  const avg = (ws: number[]) => ws.reduce((s, g) => s + score(fx, club, g, defence), 0) / ws.length;
  const before = gws.filter((g) => g < gw).slice(-3), after = gws.filter((g) => g >= gw).slice(0, 3);
  const f = (v: number) => (defence ? pct(v) : v.toFixed(1));
  const span = (ws: number[]) => (ws.length > 1 ? `GW${ws[0]}–${ws[ws.length - 1]}` : `GW${ws[0]}`);
  if (!after.length) return "";
  if (!before.length) return `${f(avg(after))} a week over ${span(after)}`;
  const d = avg(after) - avg(before), big = defence ? 0.05 : 0.2;
  return `${d > big ? "Turns easier" : d < -big ? "Turns harder" : "Little change"}: ${f(avg(before))} a week in ${span(before)}, ${f(avg(after))} in ${span(after)}`;
}

const fixtureText = (r: FixtureRow, fx: ChipFixtures | null, gw: number) =>
  r.defence
    ? `${r.club} ${versus(fx, r.club, gw)}, ${pct(score(fx, r.club, gw, true))} clean-sheet chance (${top(r.rank, "best")})`
    : `${r.club} ${versus(fx, r.club, gw)}, ${score(fx, r.club, gw, false).toFixed(1)} expected goals (${top(r.rank, "most")})`;

const span = (w: number[]) => `GW${w[0]}${w.length > 1 ? `–${w[w.length - 1]}` : ""}`;

/** A club's average week over `ws`, and where that ranks among all clubs (1 = easiest). */
function run(fx: ChipFixtures, club: string, ws: number[], defence: boolean) {
  const avg = (x: string) => ws.reduce((s, g) => s + score(fx, x, g, defence), 0) / ws.length;
  const mine = avg(club);
  return { avg: mine, rank: 1 + Object.keys(fx).filter((x) => avg(x) > mine + 1e-9).length };
}

/** A Wildcard in one week: what the weeks after it look like, who it buys for them and what it sets up. */
function wildcardReasons(o: Opt, k: ChipCase, fx: ChipFixtures | null): string[] {
  const w = k.weeks ?? [], out: string[] = [];
  if (k.early) return [`Too early to judge GW${o.gw}: only ${w.length} gameweek${w.length === 1 ? "" : "s"} of fixtures from then on ${w.length === 1 ? "is" : "are"} in view, and a Wildcard is about the weeks after it`];
  const at = (g: number) => k.parts.find((p) => p.t === "week" && p.gw === g)?.pts ?? 0;
  const first = at(w[0]);
  out.push(w.length > 1
    ? o.gain <= 0 ? `Over ${span(w)} your normal transfers do as well or better: ${sgn(first)} in GW${w[0]}, then ${sgn(o.gain - first)} from ${span(w.slice(1))}`
    : `Over ${span(w)} it adds ${sgn(o.gain)}: ${sgn(first)} in GW${w[0]}, then ${sgn(o.gain - first)} from ${span(w.slice(1))}`
    : `It adds ${sgn(o.gain)} in GW${w[0]}, the last gameweek`);
  if (fx && w.length) {
    const groups = (cards: Card[]) => {
      const m = new Map<string, { club: string; defence: boolean; names: string[] }>();
      for (const c of cards) {
        const defence = c.position === "GK" || c.position === "DEF", key = `${c.team_short}-${defence}`;
        const g = m.get(key) ?? { club: c.team_short, defence, names: [] };
        g.names.push(c.web_name);
        m.set(key, g);
      }
      return [...m.values()].map((g) => ({ ...g, ...run(fx, g.club, w, g.defence) }));
    };
    const text = (g: ReturnType<typeof groups>[number]) =>
      `${g.names.join(", ")} (${g.club}: ${w.slice(0, 5).map((x) => opponents(fx, g.club, x)).join(", ")})`;
    const buys = groups(o.in ?? []).filter((g) => g.rank <= 8).sort((a, b) => b.names.length - a.names.length || a.rank - b.rank).slice(0, 3);
    out.push(buys.length ? `Buys for the fixtures ahead: ${buys.map(text).join("; ")}` : "No strong run of fixtures to buy into; the gain comes from better players, not fixtures");
    const sells = groups(o.out ?? []).filter((g) => g.rank >= 13).sort((a, b) => b.rank - a.rank).slice(0, 2);
    if (sells.length) out.push(`Sells before a hard run: ${sells.map(text).join("; ")}`);
  }
  const n = o.in?.length ?? 0;
  if (n) out.push(`${n} change${n === 1 ? "" : "s"} at once, where you'd normally get 1 free transfer a week`);
  const hits = k.parts.find((p) => p.t === "hits");
  if (hits) out.push(hits.pts > 0 ? `Saves ${hits.pts} pts of hits` : `Costs ${-hits.pts} pts more in hits`);
  if (k.next?.length) out.push(`Builds the squad for your ${list(k.next.map((x) => `${x.chip} in GW${x.gw} (${sgn(x.gain)})`))}`);
  return out;
}

/** The best other week, for "why this one". */
const rival = (c: ChipEntry, o: Opt) => c.options.filter((x) => x.gw !== o.gw && !x.case?.early).sort((a, b) => b.gain - a.gain)[0];

const discount = (c: ChipEntry) =>
  c.chip === "Bench Boost" ? "some bench points would come from auto-subs anyway and later weeks are less certain" : "later weeks are less certain";
const firm = (d: number) => (d < CLOSE ? "Close call" : d < 2 * CLOSE ? "Fairly clear" : "Clear call");

/** How firm the call is: play = its lead over the next-best week, hold = its distance from the bar.
 *  null = held for another reason (the worker's own detail line says which). */
export function firmness(c: ChipEntry): string | null {
  const planned = chipStatus(c) !== "hold";
  const last = c.half === 2 ? 38 : 19;
  const best = c.options.find((o) => o.gw === (planned ? c.plan_gw ?? c.gw : c.gw)) ?? c.options[0];
  if (planned) {
    const r = rival(c, best);
    const lose = c.threshold != null && c.threshold <= 0 ? `. It expires after GW${last}, so saving it gains nothing` : "";
    if (!r) return `The only week in view${lose}`;
    const d = best.gain - r.gain, over = best.gain - (c.threshold ?? 0);
    if (d < 0) return `GW${r.gw} is worth ${(-d).toFixed(1)} more on its own, but GW${best.gw} fits your transfers and other chips better`;
    if (over < d) return `${firm(over)}: ${over.toFixed(1)} pts better than ${c.threshold ? "what it's worth saving for" : "not playing it"}${lose}`;
    return `${firm(d)}: ${d.toFixed(1)} pts better than GW${r.gw}, the next best week${lose}`;
  }
  if (best.case?.early) return null;
  if (c.full) {
    const from = c.options[0].gw, r = rival(c, best);
    if (best.gain < WORTH) return `No week from GW${from} to GW${last} is clearly better than playing normally. The closest is GW${best.gw} (${sgn(best.gain)})${c.chip === "Free Hit" && !c.gw_type ? ". A Blank Gameweek, once FPL confirms one, usually changes this" : ""}`;
    if (!r) return null;
    const near = c.options.filter((o) => o.gw !== best.gw && best.gain - o.gain < CLOSE).map((o) => `GW${o.gw}`);
    return near.length ? `Close call: ${near.length > 4 ? `${near.length} other weeks are` : `${list(near)} ${near.length > 1 ? "are" : "is"}`} within 1 point` : `${firm(best.gain - r.gain)}: ${(best.gain - r.gain).toFixed(1)} pts better than GW${r.gw}, the next best week`;
  }
  const bar = c.threshold ?? 0, worth = best.counts ?? best.gain, d = bar - worth;
  if (best.gain <= 0) return `Even its best week, GW${best.gw}, isn't expected to beat playing normally (${sgn(best.gain)})${bar <= 0 ? `. It expires after GW${last}` : ""}`;
  if (bar <= 0 || d <= -CLOSE) return null;
  const today = Math.abs(worth - best.gain) >= 0.1 ? `${sgn(best.gain)} in GW${best.gw} counts as ${sgn(worth)} today, because ${discount(c)}` : `${sgn(best.gain)} in GW${best.gw}`;
  if (d < 0.5) return `${firm(d)}: ${today}. That is about level with the ${bar.toFixed(1)} it's worth saving for, and playing it doesn't raise your plan's total`;
  return `${firm(d)}: ${today}. That is ${d.toFixed(1)} short of the ${bar.toFixed(1)} it's worth saving for`;
}

/** The reasons for (or against) one week, most important first. */
export function reasons(c: ChipEntry, o: Opt, fx: ChipFixtures | null, gws: number[]): string[] {
  const k = o.case;
  if (!k) return [];
  const out: string[] = [];
  const rows = fixtureRows(o, fx, gws);
  const r = rival(c, o);
  if (c.chip === "Triple Captain" && k.players[0]) {
    const p = k.players[0];
    out.push(`${p.name} projects ${p.xp.toFixed(1)} pts${p.haul != null ? `, with a ${pct(p.haul)} chance of 10 or more` : ""}`);
    if (rows[0]) out.push(fixtureText(rows[0], fx, o.gw));
  } else if (c.chip === "Bench Boost") {
    out.push(`Your bench: ${list(k.parts.filter((p) => p.t === "bench").map((p) => `${p.in} ${p.pts.toFixed(1)}`))}`);
    const best = [...rows].sort((a, b) => a.rank - b.rank)[0];
    if (best) out.push(`Best bench fixture: ${fixtureText(best, fx, o.gw)}`);
  } else if (c.chip === "Free Hit") {
    const up = k.parts.filter((p) => p.t === "swap" && p.pts > 0.3).slice(0, 3);
    const cut = -(k.parts.find((p) => p.t === "correction")?.pts ?? 0);
    out.push(`Your own team projects ${k.old.toFixed(1)}; the one-week team projects ${(k.new + cut).toFixed(1)}${cut ? `, counted as ${k.new.toFixed(1)} because one-week teams usually score less than projected` : ""}`);
    if (up.length) out.push(`Biggest upgrades: ${list(up.map((p) => `${p.in} for ${p.out} (${sgn(p.pts)})`))}`);
    const stacked = rows.filter((x) => x.names.length > 1).slice(0, 2);
    const aim = stacked.length ? stacked : [...rows].sort((a, b) => a.rank - b.rank).slice(0, 1);
    if (aim.length && aim.every((x) => x.rank > 6)) out.push("No standout fixture to target this week; it spreads across clubs");
    for (const x of aim) out.push(`${x.rank <= 6 ? "Targets" : "Uses"} ${fixtureText(x, fx, o.gw)}: ${x.names.join(", ")}`);
  } else if (c.chip === "Wildcard") {
    out.push(...wildcardReasons(o, k, fx));
  }
  if (r && !k.early) {
    const d = o.gain - r.gain;
    if (o.gain > 0 || d < 0) out.push(Math.abs(d) < 0.05 ? `Level with GW${r.gw}` : d > 0 ? `The best week in view: ${d.toFixed(1)} more than GW${r.gw}` : `GW${r.gw} is worth ${(-d).toFixed(1)} more`);
  }
  return out;
}

/** What each candidate week offers, in a few words. */
export function weekNote(chip: string, o: Opt, fx: ChipFixtures | null): string {
  const k = o.case;
  if (!k) return "";
  if (chip === "Triple Captain") {
    const c = o.captain;
    return c ? `${c.web_name}, ${versus(fx, c.team_short, o.gw)}, ${score(fx, c.team_short, o.gw, false).toFixed(1)} expected goals` : "";
  }
  if (chip === "Bench Boost") return k.parts.slice(0, 4).map((p) => `${p.in} ${p.pts.toFixed(1)}`).join(" · ");
  const changes = `${o.in?.length ?? 0} change${o.in?.length === 1 ? "" : "s"}`;
  if (chip === "Free Hit") return `Your team ${k.old.toFixed(1)}, Free Hit team ${k.new.toFixed(1)} · ${changes}`;
  if (k.early) return `Too early to judge: only ${k.weeks?.length} gameweek${k.weeks?.length === 1 ? "" : "s"} in view from here`;
  const n = k.weeks?.length ?? 0;
  return `${n} week${n === 1 ? "" : "s"} counted: ${k.old.toFixed(1)} → ${k.new.toFixed(1)} · ${changes}`;
}

export function partText(p: CasePart): { label: string; note: string } {
  switch (p.t) {
    case "captain": return { label: `${p.in}'s points, counted a third time`, note: "" };
    case "bench": return { label: p.in ?? "", note: "from your bench" };
    case "swap": return { label: `${p.in} (${p.in_club}) for ${p.out} (${p.out_club})`, note: `${(p.in_xp ?? 0).toFixed(1)} v ${(p.out_xp ?? 0).toFixed(1)}` };
    case "armband": return { label: p.in === p.out ? `Captain: ${p.in} either way` : `Captain: ${p.in} instead of ${p.out}`, note: "" };
    case "week": return { label: `GW${p.gw}`, note: `${(p.new ?? 0).toFixed(1)} v ${(p.old ?? 0).toFixed(1)}` };
    case "hits": return { label: p.pts > 0 ? "Hits you no longer take" : "Extra hits", note: "" };
    case "correction": return { label: "Correction: one-week teams usually score less than projected", note: "measured on past seasons" };
    case "follow": return { label: "Your free transfers after the rebuild", note: "" };
    default: return { label: "Line-up differences", note: "" };
  }
}

/** What playing it costs. */
export function costLines(c: ChipEntry, o: Opt): string[] {
  const bar = c.threshold ?? 0;
  const out = [c.full ? `One use between GW${c.opens} and GW38; playing it in GW${o.gw} means no other week gets it` : bar > 0
    ? `You give up a chip worth saving for about ${bar.toFixed(1)} pts in the weeks not in view yet`
    : `Saving it gains nothing: it expires after GW${c.half === 2 ? 38 : 19}`];
  if (!c.full && o.counts != null && Math.abs(o.counts - o.gain) >= 0.1) out.push(`${sgn(o.gain)} counts as ${sgn(o.counts)} today, because ${discount(c)}`);
  if (c.chip === "Free Hit") out.push("Your own squad comes back the week after, with your banked free transfers kept");
  if (c.chip === "Wildcard") out.push("The new squad is permanent; your banked free transfers are kept");
  out.push("You can play only one chip in a gameweek");
  return out;
}

/** Risks (most serious first), then what would change the call. */
export function riskLines(c: ChipEntry, o: Opt): { risks: string[]; change: string[] } {
  const k = o.case;
  if (!k) return { risks: [], change: [] };
  const risks: string[] = [], change: string[] = [];
  const squad = c.chip === "Free Hit" || c.chip === "Wildcard";
  const key = squad ? [...k.players].sort((a, b) => b.xp - a.xp) : k.players;
  for (const p of key) {
    if (p.flag) risks.push(`${p.name} is flagged${p.flag.chance != null ? ` (${p.flag.chance}% to play)` : ""}${p.flag.news ? `: ${p.flag.news}` : ""}`);
  }
  const rot = key.filter((p) => !p.flag && p.start != null && p.start < 0.75);
  if (rot.length) risks.push(`Might not start: ${list(rot.slice(0, 4).map((p) => `${p.name} (${pct(p.start!)} to start)`))}`);
  if (c.chip === "Triple Captain" && k.players[0]?.blank != null) risks.push(`${k.players[0].name} scores 2 or fewer ${pct(k.players[0].blank)} of the time, which would nearly waste the chip`);
  if (c.full) risks.push(`Early look: GW${o.gw} is still far off, so injuries, form and moved fixtures can change it`);
  else if (c.opens && c.options.length < 6) risks.push(`Early look: only ${c.options.length} of the 19 gameweeks from GW${c.opens} are in view`);
  if (RECORD[c.chip]) risks.push(RECORD[c.chip]);
  if (!risks.length) risks.push(NO_RISK);

  const worst = k.alts[0];
  if (c.chip === "Triple Captain" && worst) change.push(`If ${k.players[0].name} is ruled out, ${worst.alt} takes it and the gain becomes ${sgn(worst.alt_xp)}`);
  if (c.chip === "Bench Boost" && k.parts[0]?.in) change.push(`If ${k.parts[0].in} doesn't play, the gain drops by ${k.parts[0].pts.toFixed(1)}`);
  if (squad && worst && worst.give > 0.3) change.push(`Losing ${worst.name} hurts most: the best replacement, ${worst.alt}, is ${worst.give.toFixed(1)} pts worse${c.chip === "Wildcard" && k.weeks?.length ? ` over ${k.weeks.length} week${k.weeks.length === 1 ? "" : "s"}` : ""}`);
  const r = rival(c, o), bar = c.threshold ?? 0, worth = o.counts ?? o.gain;
  if (chipStatus(c) === "hold" && !c.full) {
    if (bar > worth) change.push(`GW${o.gw} needs about ${(bar - worth).toFixed(1)} more points to be worth playing`);
  } else if (r && o.gain >= r.gain) change.push(`GW${r.gw} takes over if it gains ${(o.gain - r.gain).toFixed(1)} on GW${o.gw}`);
  if (c.half === 2 && !c.gw_type && c.chip !== "Wildcard") {
    change.push(`A ${c.chip === "Free Hit" ? "Blank" : "Double"} Gameweek, once FPL confirms one, usually makes this chip worth far more`);
  }
  return { risks, change };
}
