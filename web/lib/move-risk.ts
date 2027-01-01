import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAll } from "@/lib/fetch-all";
import { MODEL_VERSION } from "@/lib/supabase";
import { benchRisk } from "@/lib/bench-risk";

// "Why" and "Risk" lines for every optimizer decision (transfers, hits, captain, vice, chips, rolling).
// Built only from numbers the model stored (projections + components, player status/news), no LLM, so every
// line traces to a figure. Risk thresholds are fixed rules; each risk says how big it is in plain words + a %.

export type Level = "High" | "Med" | "Low";
export type Risk = { level: Level; text: string };
export type Lines = { why: string; risks: Risk[] };

type Gw = {
  x: number; pStart: number | null; benchRisk: string | null; pBlank: number | null; pHaul: number | null; opp: string[];
  cs: number | null; dc: number | null; // expected clean-sheet and defensive-action points
  range: { p10: number; p50: number; p90: number } | null; // the simulated floor / typical / ceiling
};
export type Info = {
  name: string;
  pos: string | null;
  price: number | null; // now_cost, tenths of £m
  status: string | null;
  chance: number | null; // FPL chance of playing next round (null = no flag)
  news: string | null;
  byGw: Map<number, Gw>;
};

const pct = (v: number) => `${Math.round(v * 100)}%`;
const sgn = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;

export async function loadMoveInfo(sb: SupabaseClient, ids: number[], gws: number[]): Promise<Map<number, Info>> {
  const out = new Map<number, Info>();
  if (!ids.length || !gws.length) return out;
  const [proj, players] = await Promise.all([
    fetchAll((from, to) => sb.from("projections")
      .select("player_id, gw, x_pts, x_cs_pts, x_defcon_pts, p_start:components->p_start, lineup:components->lineup, why:components->why, range:components->range, opponents:components->opponents")
      .eq("model_version", MODEL_VERSION).in("player_id", ids).in("gw", gws)
      .order("player_id").order("gw").range(from, to)),
    sb.from("players").select("fpl_id, web_name, position, now_cost, status, chance_of_playing_next_round, news").in("fpl_id", ids),
  ]);
  for (const p of players.data ?? []) {
    out.set(p.fpl_id as number, {
      name: p.web_name as string, pos: (p.position as string | null) ?? null, price: (p.now_cost as number | null) ?? null,
      status: (p.status as string | null) ?? null,
      chance: (p.chance_of_playing_next_round as number | null) ?? null, news: (p.news as string | null) || null, byGw: new Map(),
    });
  }
  for (const r of (proj.data ?? []) as { player_id: number; gw: number; x_pts: number; x_cs_pts: number | null; x_defcon_pts: number | null; p_start: number | null;
    lineup: [boolean, number] | null; why: { last_game?: string | null; last_mins?: number | null } | null;
    range: { p_blank?: number; p_haul?: number; p10?: number; p50?: number; p90?: number } | null; opponents: string[] | null }[]) {
    out.get(r.player_id)?.byGw.set(r.gw, {
      x: Number(r.x_pts ?? 0), pStart: r.p_start ?? null,
      benchRisk: benchRisk({ p_start: r.p_start, lineup: r.lineup, why: r.why }, null)?.reason ?? null, pBlank: r.range?.p_blank ?? null,
      pHaul: r.range?.p_haul ?? null, opp: r.opponents ?? [],
      cs: r.x_cs_pts == null ? null : Number(r.x_cs_pts), dc: r.x_defcon_pts == null ? null : Number(r.x_defcon_pts),
      range: r.range?.p10 != null && r.range.p50 != null && r.range.p90 != null
        ? { p10: r.range.p10, p50: r.range.p50, p90: r.range.p90 } : null,
    });
  }
  return out;
}

const xAt = (i: Info | undefined, g: number) => i?.byGw.get(g)?.x ?? 0;

/** "Saka GW16: likely 1–9 pts, typical 4 (10+ in 12%)": the simulated floor, typical score and ceiling (PS-5). */
export function rangeLine(i: Info | undefined, g: number): string | null {
  const r = i?.byGw.get(g);
  if (!i || !r?.range) return null;
  const haul = r.pHaul != null && r.pHaul >= 0.05 ? ` (10+ in ${pct(r.pHaul)})` : "";
  return `${i.name} GW${g}: likely ${Math.round(r.range.p10)}–${Math.round(r.range.p90)} pts, typical ${Math.round(r.range.p50)}${haul}`;
}
const oppAt = (i: Info | undefined, g: number) => (i?.byGw.get(g)?.opp ?? []).join(" + ") || "no game";

/** Availability and minutes risks for a player in GW g (shared by every decision). */
function playerRisks(i: Info | undefined, g: number, blankToo: boolean): Risk[] {
  if (!i) return [];
  const out: Risk[] = [];
  if (i.status && i.status !== "a") {
    const c = i.chance;
    out.push({ level: c != null && c > 50 ? "Med" : "High", text: `${i.name} flagged${c != null ? ` (${c}% to play)` : ""}${i.news ? `: ${i.news}` : ""}` });
  }
  const d = i.byGw.get(g);
  if (!d) {
    out.push({ level: "High", text: `${i.name} has no game in GW${g}` });
    return out;
  }
  if (d.benchRisk && (!i.status || i.status === "a")) {
    out.push({ level: (d.pStart ?? 1) < 0.5 ? "High" : "Med", text: `${i.name}: ${d.benchRisk.replace(/^Benching risk: /, "benching risk, ")}` });
  }
  if (blankToo && d.pBlank != null && d.pBlank >= 0.35) {
    out.push({ level: d.pBlank >= 0.5 ? "High" : "Med", text: `${i.name} scores 2 pts or fewer ${pct(d.pBlank)} of the time` });
  }
  return out;
}

/** When nothing is flagged, still say how safe he is (start and blank chance), so every risk line has a number. */
function orBaseline(risks: Risk[], i: Info | undefined, g: number): Risk[] {
  if (risks.length) return risks;
  const d = i?.byGw.get(g);
  if (!i || !d) return [{ level: "Low", text: "No specific risk flagged" }];
  const parts = [d.pStart != null ? `starts ${pct(d.pStart)}` : null, d.pBlank != null ? `blanks ${pct(d.pBlank)}` : null].filter(Boolean);
  return [{ level: "Low", text: `No flags: ${i.name} ${parts.join(", ")}` }];
}

/** First plan GW by which the cumulative gain (ins − outs) covers `cost`; null if never within the plan. */
function payback(ins: (Info | undefined)[], outs: (Info | undefined)[], gws: number[], cost: number): number | null {
  let cum = 0;
  for (const g of gws) {
    cum += ins.reduce((s, i) => s + xAt(i, g), 0) - outs.reduce((s, i) => s + xAt(i, g), 0);
    if (cum >= cost && cum > 0) return g;
  }
  return null;
}

/** One transfer pair, made in GW `gw`; `rest` = the plan's GWs from gw on. */
export function transferLines(outId: number, inId: number, gw: number, rest: number[], info: Map<number, Info>): Lines {
  const o = info.get(outId), i = info.get(inId);
  const total = rest.reduce((s, g) => s + xAt(i, g) - xAt(o, g), 0);
  const now = xAt(i, gw) - xAt(o, gw);
  const pay = payback([i], [o], rest, 0);
  const next3 = rest.slice(0, 3);
  const why = `${sgn(total)} pts over ${rest.length} GW${rest.length === 1 ? "" : "s"} (${sgn(now)} in GW${gw}). `
    + `Next games: ${i?.name ?? "in"} ${next3.map((g) => oppAt(i, g)).join(", ")} vs ${o?.name ?? "out"} ${next3.map((g) => oppAt(o, g)).join(", ")}`;
  const risks = playerRisks(i, gw, true);
  if (now < 0) risks.push({ level: "Med", text: `Worse in GW${gw} itself (${sgn(now)}); the gain comes later` });
  if (pay == null) risks.push({ level: "High", text: "Doesn't overtake the sold player within the plan" });
  else if (rest.indexOf(pay) >= 3) risks.push({ level: "Med", text: `Only ahead from GW${pay}; projections that far out are less reliable` });
  const late = rest.slice(3).reduce((s, g) => s + xAt(i, g) - xAt(o, g), 0);
  if (total > 0 && late / total > 0.6) risks.push({ level: "Med", text: `${pct(late / total)} of the gain comes after GW${rest[2]}` });
  const oh = o?.byGw.get(gw)?.pHaul;
  if (oh != null && oh >= 0.1) risks.push({ level: "Low", text: `${o?.name} hauls (10+) ${pct(oh)} of the time in GW${gw}; you'd miss it` });
  return { why, risks: orBaseline(risks, i, gw) };
}

/** The strategy behind buying a player, in plain words, when there is one beyond "more points": a cheap regular
 *  starter who funds the XI (often a bench pick), a defender on a leaky team who scores through minutes and defensive
 *  actions, and his part in a planned Bench Boost. Null when none applies. `bench`: his place in the plan's first-week
 *  squad; `bboost`: the GW the plan plays Bench Boost. */
export function roleLine(inId: number, gw: number, info: Map<number, Info>, ctx: { bench: boolean; bboost: number | null }): string | null {
  const i = info.get(inId), d = i?.byGw.get(gw);
  if (!i || !d || i.price == null) return null;
  const parts: string[] = [];
  const cheap = i.price <= (i.pos === "GK" || i.pos === "DEF" ? 45 : 50);
  const nailed = (d.pStart ?? 0) >= 0.7;
  if (cheap && nailed) {
    parts.push(`${ctx.bench ? "Bench pick: cheap" : "Cheap"} at £${(i.price / 10).toFixed(1)}m and expected to start (${pct(d.pStart ?? 0)}), so more of your budget goes into the players who score most`);
  } else if (ctx.bench) {
    parts.push("Bought for the bench");
  }
  if (i.pos === "DEF" && d.cs != null && d.dc != null && d.cs < 0.6 && d.dc >= 0.6) {
    parts.push(`His club rarely keeps clean sheets (${d.cs.toFixed(1)} pts expected from them in GW${gw}); his points come from playing every minute and from defensive actions (${d.dc.toFixed(1)} pts)`);
  }
  const bb = ctx.bboost != null && ctx.bboost >= gw && (ctx.bench || cheap) ? i.byGw.get(ctx.bboost) : undefined;
  if (bb) parts.push(`He counts in your GW${ctx.bboost} Bench Boost: ${bb.x.toFixed(1)} pts expected`);
  return parts.length ? `${parts.join(". ")}.` : null;
}

/** A GW's hit: do all of that GW's moves recover FPL's −4 per hit, and when? */
export function hitLines(outIds: number[], inIds: number[], hits: number, rest: number[], info: Map<number, Info>): Lines {
  const cost = 4 * hits;
  const ins = inIds.map((id) => info.get(id)), outs = outIds.map((id) => info.get(id));
  const pay = payback(ins, outs, rest, cost);
  const total = rest.reduce((s, g) => s + ins.reduce((a, i) => a + xAt(i, g), 0) - outs.reduce((a, o) => a + xAt(o, g), 0), 0);
  const first = ins.reduce((a, i) => a + xAt(i, rest[0]), 0) - outs.reduce((a, o) => a + xAt(o, rest[0]), 0);
  const why = `−${cost} hit for ${sgn(total)} pts over the plan (${sgn(first)} in GW${rest[0]})`
    + (pay != null ? `; pays back by GW${pay}` : "");
  const risks: Risk[] = [];
  if (pay == null) risks.push({ level: "High", text: `Doesn't recover the −${cost} within the plan` });
  else {
    const k = rest.indexOf(pay) + 1;
    if (k > 3) risks.push({ level: "High", text: `Takes ${k} GWs to recover the −${cost}; one bad week and it's still unpaid` });
    else if (k > 1) risks.push({ level: "Med", text: `Needs ${k} GWs to recover the −${cost}` });
    else risks.push({ level: "Low", text: `Recovers the −${cost} in GW${pay} if projections hold` });
  }
  return { why, risks };
}

/** Captain (or vice) for GW g; `alt` = the best other starter by projected points. */
export function captainLines(id: number, g: number, alt: number | null, info: Map<number, Info>, vice = false): Lines {
  const c = info.get(id), a = alt != null ? info.get(alt) : undefined;
  const x = xAt(c, g);
  const why = vice
    ? `Takes the armband if the captain doesn't play: ${x.toFixed(1)} pts projected (${oppAt(c, g)})`
    : `${x.toFixed(1)} pts projected (${oppAt(c, g)})` + (a ? `, vs ${a.name} ${xAt(a, g).toFixed(1)} (${oppAt(a, g)}), the next best` : "");
  const risks = playerRisks(c, g, true);
  const d = c?.byGw.get(g);
  if (!vice && d?.pBlank != null && d.pBlank < 0.35) risks.push({ level: "Low", text: `Blanks ${pct(d.pBlank)} of the time; hauls (10+) ${pct(d.pHaul ?? 0)}` });
  // A play style (or a kept captain, worker CAP_STICKY) can pick a captain who projects a little less than the best
  // other starter: say that plainly instead of "−0.2 pts ahead".
  const gap = a ? xAt(c, g) - xAt(a, g) : null;
  if (!vice && a && gap != null && gap < 0)
    risks.push({ level: "Med", text: `${a.name} projects ${(-gap).toFixed(1)} pts more; ${c?.name ?? "this pick"} is preferred for your play style or to avoid switching for a near-tie` });
  else if (!vice && a && gap != null && gap < 0.5) risks.push({ level: "Med", text: `Close call: only ${gap.toFixed(1)} pts ahead of ${a.name}` });
  return { why, risks: orBaseline(risks, c, g) };
}

/** Rolling the free transfer in GW g: what you keep, and the risks in the squad you're keeping. */
export function rollLines(xi: number[], g: number, free: number, info: Map<number, Info>): Lines {
  const risks = xi.flatMap((id) => playerRisks(info.get(id), g, false));
  return {
    why: `No move beats keeping the squad by enough this week; you carry ${free} free transfer${free === 1 ? "" : "s"} into GW${g + 1}`,
    risks: risks.length ? risks : [{ level: "Low", text: "Every starter is fit and expected to start" }],
  };
}

/** A chip the plan uses now or later. `bench` = your current bench ids, `cap` = this week's captain. */
export function chipLines(chip: { chip: string; gw: number; gain: number; detail: string; threshold?: number; gw_type?: string },
  firstGw: number, bench: number[], cap: number | null, info: Map<number, Info>): Lines {
  const bar = chip.threshold != null && chip.threshold > 0 ? chip.threshold : null;
  const detail = chip.detail ? chip.detail[0].toUpperCase() + chip.detail.slice(1) : "";
  const why = `${sgn(chip.gain)} pts over playing normally in GW${chip.gw}${bar != null ? ` (bar to use it: +${bar.toFixed(1)})` : ""}. ${detail}`;
  const risks: Risk[] = [];
  if (bar != null && chip.gain < bar * 1.25)
    risks.push({ level: "Med", text: `Only just clears the bar (+${chip.gain.toFixed(1)} vs +${bar.toFixed(1)})` });
  // Doubles are usually announced in the second half (cup ties), so only there can waiting for one pay.
  if (chip.gw >= 20 && chip.gw_type !== "DGW" && (chip.chip === "Bench Boost" || chip.chip === "Triple Captain"))
    risks.push({ level: "Med", text: "Not a Double Gameweek; one announced later this half would usually be worth more" });
  if (chip.gw > firstGw + 2) risks.push({ level: "Low", text: `Planned ${chip.gw - firstGw} GWs ahead; re-checked every week` });
  if (chip.chip === "Bench Boost" && chip.gw === firstGw) {
    const low = bench.map((id) => info.get(id)).filter((i) => (i?.byGw.get(firstGw)?.pStart ?? 1) < 0.75);
    if (low.length) risks.push({ level: "High", text: `Bench may not play: ${low.map((i) => `${i!.name} ${pct(i!.byGw.get(firstGw)!.pStart!)}`).join(", ")} to start` });
  }
  if (chip.chip === "Triple Captain" && chip.gw === firstGw && cap != null) {
    const d = info.get(cap)?.byGw.get(firstGw);
    if (d?.pBlank != null) risks.push({ level: d.pBlank >= 0.35 ? "High" : "Med", text: `Captain blanks ${pct(d.pBlank)} of the time; the chip is then worth 2 pts or fewer` });
  }
  if (chip.chip === "Wildcard" || chip.chip === "Free Hit")
    risks.push({ level: "Low", text: "The rebuilt squad is chosen on projections; injuries after the deadline aren't covered" });
  return { why, risks: risks.length ? risks : [{ level: "Low", text: "No specific risk flagged" }] };
}

/** The worst level, for the badge. */
export const topLevel = (r: Risk[]): Level => (r.some((x) => x.level === "High") ? "High" : r.some((x) => x.level === "Med") ? "Med" : "Low");
