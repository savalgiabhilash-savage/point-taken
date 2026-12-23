// Play style: a user's style dials and goal (profiles.style_dials, migration 0034; profiles.goal, 0018). The optimizer
// plans with the dials (worker/fpl_worker/risk.py); profiles.risk keeps the nearest Safe / Balanced / Bold as a
// summary. The goal routes the user to the right feature.

export type Risk = "safe" | "balanced" | "bold";
export type Goal = "this_gw" | "long_term" | "mini_league" | "rank" | "chips" | "experts";

export const RISK: Record<Risk, { label: string; blurb: string }> = {
  safe: { label: "Safe", blurb: "High floors, template picks, no rotation risks, hits only when clear-cut" },
  balanced: { label: "Balanced", blurb: "The most expected points (the app's default)" },
  bold: { label: "Bold", blurb: "High ceilings and differentials, more willing to take a −4" },
};

// Each goal: a label and where to act on it (first link = the main one).
export const GOALS: Record<Goal, { label: string; links: { href: string; label: string }[] }> = {
  this_gw: { label: "Best score this gameweek", links: [{ href: "/best", label: "Best XI" }, { href: "/team", label: "Captain & bench" }] },
  long_term: { label: "Plan transfers for the coming weeks", links: [{ href: "/optimizer", label: "Transfer plan" }, { href: "/fixtures", label: "Fixtures" }] },
  mini_league: { label: "Beat my mini-league", links: [{ href: "/leagues", label: "Rivals" }, { href: "/differentials", label: "Differentials" }] },
  rank: { label: "Climb my overall rank", links: [{ href: "/optimizer", label: "Transfer plan" }, { href: "/form", label: "In-form picks" }] },
  chips: { label: "Get the most from my chips", links: [{ href: "/chips", label: "Chips" }, { href: "/optimizer", label: "Plan" }] },
  experts: { label: "Follow top managers and FPL experts", links: [{ href: "/experts", label: "Experts" }, { href: "/optimizer?view=planner", label: "Planner" }] },
};

export type Question = { q: string; options: { label: string; score: number }[] };

// The interview's page questions: each answer turns on one page (the `needs` in lib/sections.ts), so nobody gets a tab they
// didn't ask for. "research" is skipped for people who just want to be told what to do.
export type Need = "compare" | "form" | "ceiling" | "low_owned" | "fixtures" | "set_pieces" | "prices" | "lab" | "news" | "lineups" | "best" | "rate" | "review" | "stats" | "accuracy";
export type NeedStep = "research" | "deadline" | "after";
export const NEED_QUESTIONS: Record<NeedStep, { q: string; options: { key: Need; label: string }[] }> = {
  research: {
    q: "When you choose players, what do you look at?",
    options: [
      { key: "fixtures", label: "Who has easy games coming up" },
      { key: "compare", label: "Two or three players side by side" },
      { key: "form", label: "Who's in form" },
      { key: "ceiling", label: "Who could score really big" },
      { key: "low_owned", label: "Good players few managers own" },
      { key: "set_pieces", label: "Who takes penalties and free kicks" },
      { key: "prices", label: "Price rises and falls" },
      { key: "lab", label: "My own numbers: I'd like to build a model" },
    ],
  },
  deadline: {
    q: "Before a deadline, what do you want to check?",
    options: [
      { key: "news", label: "Injuries and team news" },
      { key: "lineups", label: "Who is expected to start" },
      { key: "best", label: "The best possible team this week" },
      { key: "rate", label: "How good my squad is, and its weak spots" },
    ],
  },
  after: {
    q: "After the games, what do you want to see?",
    options: [
      { key: "review", label: "How my choices did against the app's plan" },
      { key: "stats", label: "Top scorers and stats" },
      { key: "accuracy", label: "How often the app gets it right" },
    ],
  },
};
const ALL_NEEDS = Object.values(NEED_QUESTIONS).flatMap((x) => x.options.map((o) => o.key));
/** The page answers saved by the last interview (style_dials.needs). */
export function asNeeds(styleDials: unknown): Need[] {
  const l = (styleDials as { needs?: unknown } | null)?.needs;
  return Array.isArray(l) ? ALL_NEEDS.filter((n) => l.includes(n)) : [];
}

// The interview: goals (any number of them), how much they want to decide themselves, the page questions above, these four
// questions (one per style dial, each −1 … +1), then their tabs to check before saving.
export const QUIZ: Question[] = [
  {
    q: "Your captain blanks while the popular pick hauls. How does that feel?",
    options: [
      { label: "Awful: I'd rather captain who everyone has", score: -1 },
      { label: "It happens", score: 0 },
      { label: "Fine: my pick will win other weeks", score: 1 },
    ],
  },
  {
    q: "Would you take a −4 hit for a player you're confident in?",
    options: [
      { label: "Rarely: hits are costly", score: -1 },
      { label: "If the numbers say so", score: 0 },
      { label: "Yes, I'll chase a good move", score: 1 },
    ],
  },
  {
    q: "A cheaper player with big upside, but he might not start. In or out?",
    options: [
      { label: "Out: I want nailed starters", score: -1 },
      { label: "Depends on the price", score: 0 },
      { label: "In: upside wins", score: 1 },
    ],
  },
  {
    q: "Template squad or your own picks?",
    options: [
      { label: "Template: don't fall behind", score: -1 },
      { label: "Mostly template, a few of my own", score: 0 },
      { label: "My own: differentials win leagues", score: 1 },
    ],
  },
];

// Style dials (PS-1): one per question above, each −1 / 0 / +1 (the answer's score). Safe = all −1, Balanced =
// all 0, Bold = all +1; any other mix is "custom". risk.py turns them into the plan's values.
export type Dial = "captain" | "hits" | "rotation" | "template";
export type DialValue = -1 | 0 | 1;
export type Dials = Record<Dial, DialValue>;
export type Style = Risk | "custom";

export const DIALS: { key: Dial; label: string; what: string; options: [string, string, string] }[] = [
  { key: "captain", label: "Captain", what: "who gets the armband", options: ["Popular, high floor", "Most expected points", "Punt: high ceiling"] },
  { key: "hits", label: "−4 hits", what: "how readily the plan takes a hit", options: ["Rarely", "When the numbers say so", "Readily"] },
  { key: "rotation", label: "Upside vs minutes", what: "players with a big ceiling who might not start", options: ["Nailed starters", "Neutral", "Take the upside"] },
  { key: "template", label: "Template vs differentials", what: "how much ownership matters", options: ["Template", "Mix", "Differentials"] },
];

export const presetDials = (r: Risk): Dials => {
  const v: DialValue = r === "safe" ? -1 : r === "bold" ? 1 : 0;
  return { captain: v, hits: v, rotation: v, template: v };
};

/** Saved dials, or the preset for the saved risk when there are none (before the quiz / migration 0034). */
export function asDials(v: unknown, risk: Risk): Dials {
  if (!v || typeof v !== "object") return presetDials(risk);
  const o = v as Record<string, unknown>;
  const one = (k: Dial): DialValue => (o[k] === -1 || o[k] === 1 ? (o[k] as DialValue) : 0);
  return { captain: one("captain"), hits: one("hits"), rotation: one("rotation"), template: one("template") };
}

/** The user's own mix, kept in style_dials.custom while a preset is in use; null if they never made one. */
export function savedCustom(styleDials: unknown, risk: Risk): Dials | null {
  const now = asDials(styleDials, risk);
  if (styleOf(now) === "custom") return now;
  const kept = (styleDials as { custom?: unknown } | null)?.custom;
  return kept ? asDials(kept, risk) : null;
}

/** The mini-leagues chosen for the goal "Beat my mini-league" (style_dials.leagues): Rivals compares them; the plan doesn't use them. */
export function asLeagues(v: unknown): number[] {
  const l = Array.isArray(v) ? v : (v as { leagues?: unknown } | null)?.leagues;
  return Array.isArray(l) ? [...new Set(l.filter((x): x is number => Number.isInteger(x) && x > 0))].sort((a, b) => a - b).slice(0, 10) : [];
}

/** Safe / Balanced / Bold when the dials match a preset, else custom. */
export function styleOf(d: Dials): Style {
  return (["safe", "balanced", "bold"] as const).find((r) => DIALS.every(({ key }) => d[key] === presetDials(r)[key])) ?? "custom";
}

/** Nearest preset (profiles.risk summary): total ≤ −2 Safe, ≥ +2 Bold, else Balanced. */
export function riskOf(d: Dials): Risk {
  const total = DIALS.reduce((s, { key }) => s + d[key], 0);
  return total <= -2 ? "safe" : total >= 2 ? "bold" : "balanced";
}

export const styleLabel = (s: Style) => (s === "custom" ? "Custom" : RISK[s].label);
export const styleBlurb = (s: Style) => (s === "custom" ? "Your own mix of the four dials" : RISK[s].blurb);

export function scoreQuiz(answers: number[]): Dials {
  const score = (i: number) => (QUIZ[i].options[answers[i]]?.score ?? 0) as DialValue;
  return { captain: score(0), hits: score(1), rotation: score(2), template: score(3) };
}

export const asRisk = (v: unknown): Risk => (v === "safe" || v === "bold" ? v : "balanced");
/** The user's goals: style_dials.goals, or the single profiles.goal saved before there could be several. */
export function asGoals(goal: unknown, styleDials: unknown): Goal[] {
  const saved = (styleDials as { goals?: unknown } | null)?.goals;
  const l: unknown[] = Array.isArray(saved) ? saved : [goal];
  return (Object.keys(GOALS) as Goal[]).filter((g) => l.includes(g));
}

// Season replays behind the style recommendation (worker optimizer_backtest, 2026-12-18): 8-GW plans with chips and
// the points-first rule (STYLE_MARGIN 0.5), 2023/24 · 2024/25 · 2025/26 · 2026/27 to GW15, real points scored.
// `tested` holds custom dial mixes replayed the same way (captain,hits,rotation,template). The recommendation is the
// preset with the most points; re-run the replays and update these numbers when the optimizer or model changes.
export const STYLE_REPLAY = {
  presets: { balanced: 8725, safe: 8492, bold: 8557 } as Record<Risk, number>,
  tested: { "0,-1,-1,1": 8617 } as Record<string, number>,
  basis: "4 seasons replayed (2023/24 to this season), 8-week plans with chips",
};

export const dialsKey = (d: Dials) => DIALS.map(({ key }) => d[key]).join(",");

/** The recommended preset (most replay points) and how the user's style compares (null when not replayed). */
export function recommendStyle(d: Dials): { best: Risk; bestPts: number; mine: number | null; gap: number | null } {
  const p = STYLE_REPLAY.presets;
  const best = (Object.keys(p) as Risk[]).reduce((a, b) => (p[b] > p[a] ? b : a));
  const s = styleOf(d);
  const mine = s === "custom" ? (STYLE_REPLAY.tested[dialsKey(d)] ?? null) : p[s];
  return { best, bestPts: p[best], mine, gap: mine == null ? null : p[best] - mine };
}
