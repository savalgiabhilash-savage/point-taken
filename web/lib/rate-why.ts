import { createSupabaseServerClient } from "@/lib/supabase";
import { loadCompareDetails, type CompareDetail } from "@/lib/compare-detail";
import type { RatedPlayer, Upgrade } from "@/lib/rate";

// Why each "weakest spot" move on Rate my team is suggested. Every line is built from numbers the model stored on
// the projections (lib/compare-detail.ts) or from the rating itself (lib/rate.ts); no AI text.

export type MoveWhy = { weak: string[]; better: string[]; gain: string[]; risks: string[]; weeks: { gw: number; out: string; outXp: number; in: string; inXp: number }[] };

const pct = (v: number) => `${Math.round(v * 100)}%`;
const f1 = (v: number) => v.toFixed(1);
const sgn = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;
const POS_NAME: Record<string, string> = { GK: "goalkeepers", DEF: "defenders", MID: "midfielders", FWD: "forwards" };
const names = (ps: RatedPlayer[]) => ps.map((p) => `${p.name} (${f1(p.xp5)})`).join(" and ");

const PARTS: [keyof CompareDetail["comps"], string][] = [
  ["goals", "goals"], ["assists", "assists"], ["cs", "clean sheets"], ["bonus", "bonus"], ["defcon", "defensive contributions"],
  ["appearance", "playing time"], ["saves", "saves"], ["deductions", "goals conceded and cards"],
];

type Flag = { status: string | null; chance: number | null; news: string | null };
const flagLine = (p: RatedPlayer, f: Flag | undefined) =>
  f?.status && f.status !== "a" ? `${p.name} is flagged${f.chance != null ? ` (${f.chance}% to play)` : ""}${f.news ? `: ${f.news}` : ""}` : null;

function explain(u: Upgrade, o: CompareDetail, i: CompareDetail, flags: Map<number, Flag>, bank: number): MoveWhy {
  const n = o.gws.length;
  const weak: string[] = [], better: string[] = [], gain: string[] = [], risks: string[] = [];

  // Why the player going out is the weak spot.
  const pos = POS_NAME[u.out.pos] ?? "players";
  weak.push(`Projected ${f1(u.out.xp5)} pts over the next ${n} GWs.` + (u.betterAtPrice > 0
    ? ` ${u.betterAtPrice} of the ${pos} costing £${f1(u.out.price)}m or less ${u.betterAtPrice === 1 ? "is" : "are"} projected more.`
    : ` Nobody at £${f1(u.out.price)}m or less is projected more, so this is about spending money you have on a better player.`));
  if (!u.outStarts) weak.push("Doesn't make your best XI, so this money is sitting on your bench.");
  const outFlag = flagLine(u.out, flags.get(u.out.id));
  if (outFlag) weak.push(`${outFlag}.`);
  if (o.pStart < 0.75) weak.push(`Starts only ${pct(o.pStart)} of games, about ${o.minsPerGame} minutes a game.`);
  const blank = o.gws.filter((g) => g.opp === "No game").map((g) => `GW${g.gw}`);
  if (blank.length) weak.push(`No game in ${blank.join(", ")}.`);

  // Where the extra points come from.
  const diffs = PARTS.map(([k, label]) => ({ label, d: i.comps[k] - o.comps[k] }));
  const up = diffs.filter((x) => x.d >= 0.3).sort((a, b) => b.d - a.d).slice(0, 3);
  const down = diffs.filter((x) => x.d <= -0.3).sort((a, b) => a.d - b.d).slice(0, 2);
  if (up.length) better.push(`Extra points from ${up.map((x) => `${x.label.startsWith("goals conceded") ? "fewer " : ""}${x.label} (${sgn(x.d)})`).join(", ")}`
    + (down.length ? `, partly offset by ${down.map((x) => `${x.label} (${sgn(x.d)})`).join(", ")}.` : "."));
  if (i.minsPerGame - o.minsPerGame >= 5) better.push(`Plays more: about ${i.minsPerGame} minutes a game vs ${o.minsPerGame}.`);
  if (u.out.pos === "MID" || u.out.pos === "FWD") {
    if (i.teamXgFor - o.teamXgFor >= 0.15) better.push(`${u.in.team} should score more: ${f1(i.teamXgFor)} expected goals a game vs ${f1(o.teamXgFor)} for ${u.out.team}.`);
    if (i.xgShare - o.xgShare >= 0.04) better.push(`Gets a bigger share of the team's chances: ${pct(i.xgShare)} of its expected goals vs ${pct(o.xgShare)}.`);
  } else if (i.pCs - o.pCs >= 0.04) {
    better.push(`Better clean-sheet chance: ${pct(i.pCs)} a game vs ${pct(o.pCs)}.`);
  }
  if (i.fdr != null && o.fdr != null && o.fdr - i.fdr >= 0.2) better.push(`Easier fixtures: average difficulty ${f1(i.fdr)} vs ${f1(o.fdr)} (1 easy, 5 hard).`);
  if (i.setpieces.length) better.push(`Set pieces: ${i.setpieces.join(", ").toLowerCase()}.`);
  if (u.next) better.push(`Next best within budget: ${u.next.p.name} (£${f1(u.next.p.price)}m), ${sgn(u.next.gain)}.`);

  // How the headline gain is made up.
  if (u.outStarts && !u.dropped.length && !u.added.length) {
    gain.push(`Takes ${u.out.name}'s place in your best XI: ${f1(u.in.xp5)} vs ${f1(u.out.xp5)}, ${sgn(u.in.xp5 - u.out.xp5)}.`);
  } else {
    gain.push(`${u.in.name} (${f1(u.in.xp5)}) comes into your best XI`
      + (u.added.length ? ` with ${names(u.added)}` : "")
      + `, in place of ${names([...(u.outStarts ? [u.out] : []), ...u.dropped])}: ${sgn(u.gain - u.capGain)}.`);
  }
  if (u.capGain >= 0.05) gain.push(`Also becomes your captain, worth another ${sgn(u.capGain)}.`);
  else if (u.capGain <= -0.05) gain.push(`You lose your current captain, which costs ${f1(-u.capGain)}.`);
  const cost = u.in.price - u.out.price;
  gain.push((cost > 0.04 ? `Costs £${f1(cost)}m more` : cost < -0.04 ? `Frees up £${f1(-cost)}m` : "Costs the same") + `, leaving £${f1(Math.max(0, bank - cost))}m in the bank.`);

  // What could go wrong.
  const inFlag = flagLine(u.in, flags.get(u.in.id));
  if (inFlag) risks.push(`${inFlag}.`);
  if (i.pStart < 0.75) risks.push(`${u.in.name} starts only ${pct(i.pStart)} of games.`);
  const worse = i.gws.filter((g, k) => g.xp < o.gws[k].xp);
  if (worse.length) risks.push(`${u.in.name} is projected lower than ${u.out.name} in ${worse.map((g) => `GW${g.gw}`).join(", ")}.`);
  risks.push(`${u.in.name} is expected to score 2 pts or fewer in about ${Math.round(i.blanks)} of the ${n} GWs; likely total ${Math.round(i.lo)}–${Math.round(i.hi)} pts vs ${Math.round(o.lo)}–${Math.round(o.hi)} for ${u.out.name}.`);
  if (u.gain < 2) risks.push("The gain is small. Only worth it with a spare free transfer, never for a −4 hit.");
  else if (u.gain < 4) risks.push("Worth a free transfer, but not a −4 hit.");

  return { weak, better, gain, risks, weeks: o.gws.map((g, k) => ({ gw: g.gw, out: g.opp, outXp: g.xp, in: i.gws[k].opp, inXp: i.gws[k].xp })) };
}

/** Reasons for each suggested move, keyed by the id of the player going out. */
export async function loadMoveWhy(upgrades: Upgrade[], bank: number): Promise<Map<number, MoveWhy>> {
  const ids = [...new Set(upgrades.flatMap((u) => [u.out.id, u.in.id]))];
  if (!ids.length) return new Map();
  const [details, players] = await Promise.all([
    loadCompareDetails(ids, 5),
    createSupabaseServerClient().from("players").select("fpl_id, status, chance_of_playing_next_round, news").in("fpl_id", ids),
  ]);
  const byId = new Map(details.map((d) => [d.id, d]));
  const flags = new Map((players.data ?? []).map((p) => [p.fpl_id as number, {
    status: p.status as string | null, chance: p.chance_of_playing_next_round as number | null, news: (p.news as string | null) || null }]));
  return new Map(upgrades.flatMap((u) => {
    const o = byId.get(u.out.id), i = byId.get(u.in.id);
    return o && i ? [[u.out.id, explain(u, o, i, flags, bank)] as const] : [];
  }));
}
