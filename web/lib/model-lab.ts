// Model Lab (Pro): users build their own expected-points model by re-weighting the ingredients of Point Taken's
// model. Every projection is stored already split into its parts (projections.x_*_pts) with the inputs behind
// them (projections.components: start chance, availability, news, line-ups, fixtures, odds, set pieces, crowd,
// calibration, outcome range...). A model here is a set of dials; labXp() rebuilds a player's projection for
// one gameweek from those stored parts, so it runs instantly in the browser with no worker call.
//
// The structure stays the real model's: minutes × chances × fixture. Dials change how much each ingredient
// counts (1 = Point Taken's value). Shared by the Lab page, the scoring against actual points
// (prediction_log.lab, migration 0031) and "Plan with my model" (server: lab_projections).

export type Position = "GK" | "DEF" | "MID" | "FWD";

/** One player × gameweek, as stored (projections row + a few players columns). */
export type LabRow = {
  id: number; gw: number; pos: Position; cost: number; form: number; ict: number;
  x: { app: number; goals: number; assist: number; cs: number; saves: number; defcon: number; bonus: number; ded: number; total: number };
  c: Components;
};
type Range = { p10?: number; p50?: number; p90?: number; p_haul?: number };
type Term = { base?: number; term?: number } | null;
export type Components = {
  calibration?: number; level_calibration?: number; crowd_pts?: number; p_start?: number;
  atk_mult?: number[]; p_cs?: number[]; rest_days?: (number | null)[]; opponents?: string[]; odds?: boolean[];
  range?: Range; f?: { penalty?: Term; setpiece?: Term; scorer?: Term; lineup?: Term; return?: Term | { base?: number; term?: number } };
  why?: {
    own?: number; avail?: number; fpl_avail?: number; news_adj?: number; start_rate?: number;
    season?: { xg?: number; xa?: number; min?: number }; last?: { xg?: number; xa?: number; min?: number };
    price?: { p_rise?: number; p_fall?: number };
  };
};

const GOAL_PTS: Record<Position, number> = { GK: 10, DEF: 6, MID: 5, FWD: 4 };
const CONGESTION = 0.08;
const TILT_MAX = 1.6; // the tilts together move a projection by at most ×1.6 either way // context_model.CONGESTION: start chance cut for a game within 3 days of another

export type DialKey =
  | "selfCorrect" | "nailed" | "news" | "flags" | "lineups" | "congestion" | "returning" | "appearance"
  | "goals" | "assists" | "penalties" | "setpieces" | "scorerOdds" | "attackFixtures" | "home"
  | "cleanSheets" | "defFixtures" | "defcon" | "saves" | "bonus" | "cards"
  | "fplForm" | "ict" | "thisSeason"
  | "crowd" | "differential" | "upside" | "value" | "priceRise";

export type Dial = {
  key: DialKey; group: string; label: string; help: string;
  min: number; max: number; step: number; def: number;
  /** how a value reads ("×1.2", "On", "+0.4") */
  kind: "mult" | "toggle" | "tilt";
};

export const GROUPS = [
  { id: "minutes", title: "Minutes & availability", blurb: "Every point depends on playing. Decide how much to trust who starts." },
  { id: "attack", title: "Attack", blurb: "Goals and assists, and the inputs behind them." },
  { id: "defence", title: "Defence & goalkeepers", blurb: "Clean sheets, defensive contributions and saves." },
  { id: "extras", title: "Bonus & cards", blurb: "The points around the edges." },
  { id: "form", title: "Form & data", blurb: "Which evidence about a player you believe." },
  { id: "crowd", title: "Crowd, risk & value", blurb: "Ownership, upside and price." },
  { id: "engine", title: "Engine", blurb: "Point Taken's own corrections." },
] as const;

export const DIALS: Dial[] = [
  // Minutes
  { key: "nailed", group: "minutes", label: "Favour nailed starters", help: "Above 1 pushes down players who might not start (rotation, doubts); below 1 gives them more credit.", min: 0, max: 3, step: 0.1, def: 1, kind: "mult" },
  { key: "flags", group: "minutes", label: "Trust FPL injury flags", help: "How much a 75% / 50% / 25% flag cuts a player. 0 ignores flags (but not ruled-out players).", min: 0, max: 2, step: 0.1, def: 1, kind: "mult" },
  { key: "news", group: "minutes", label: "React to injury & rotation news", help: "How much the news layer (press conferences, reports) cuts a player's minutes.", min: 0, max: 2, step: 0.1, def: 1, kind: "mult" },
  { key: "lineups", group: "minutes", label: "Trust predicted line-ups", help: "How much a predicted XI (named or left out) moves the start chance.", min: 0, max: 2, step: 0.1, def: 1, kind: "mult" },
  { key: "congestion", group: "minutes", label: "Rotation after midweek games", help: "How much a game within 3 days of a cup or European tie cuts the start chance.", min: 0, max: 3, step: 0.1, def: 1, kind: "mult" },
  { key: "returning", group: "minutes", label: "Back-from-injury ramp", help: "How quickly a player returning from absence is trusted to start again.", min: 0, max: 2, step: 0.1, def: 1, kind: "mult" },
  { key: "appearance", group: "minutes", label: "Appearance points", help: "The 1–2 points for playing (60+ minutes = 2).", min: 0, max: 2, step: 0.1, def: 1, kind: "mult" },
  // Attack
  { key: "goals", group: "attack", label: "Goals", help: "Points from expected goals (xG share of the team's chances).", min: 0, max: 2, step: 0.05, def: 1, kind: "mult" },
  { key: "assists", group: "attack", label: "Assists", help: "Points from expected assists.", min: 0, max: 2, step: 0.05, def: 1, kind: "mult" },
  { key: "penalties", group: "attack", label: "Penalty takers", help: "The extra goals from being first-choice on penalties.", min: 0, max: 3, step: 0.1, def: 1, kind: "mult" },
  { key: "setpieces", group: "attack", label: "Corners & free kicks", help: "The extra chances from taking corners and direct free kicks.", min: 0, max: 3, step: 0.1, def: 1, kind: "mult" },
  { key: "scorerOdds", group: "attack", label: "Bookmakers' scorer odds", help: "How much the anytime-goalscorer market moves a player (next gameweek).", min: 0, max: 3, step: 0.1, def: 1, kind: "mult" },
  { key: "attackFixtures", group: "attack", label: "Attacking fixtures matter", help: "Above 1 makes easy opponents (weak defences) count more for goals, assists and bonus.", min: 0, max: 3, step: 0.1, def: 1, kind: "mult" },
  { key: "home", group: "attack", label: "Home advantage (extra)", help: "On top of the home edge already in the model: above 1 favours home games, below 1 away games.", min: 0.8, max: 1.25, step: 0.01, def: 1, kind: "mult" },
  // Defence
  { key: "cleanSheets", group: "defence", label: "Clean sheets", help: "Points from clean-sheet chances (GK, DEF, and 1 for MID).", min: 0, max: 2, step: 0.05, def: 1, kind: "mult" },
  { key: "defFixtures", group: "defence", label: "Defensive fixtures matter", help: "Above 1 makes weak attacking opponents count more for clean sheets.", min: 0, max: 3, step: 0.1, def: 1, kind: "mult" },
  { key: "defcon", group: "defence", label: "Defensive contributions", help: "The 2 points for 10 (DEF) or 12 (MID/FWD) clearances, blocks, interceptions, tackles.", min: 0, max: 3, step: 0.1, def: 1, kind: "mult" },
  { key: "saves", group: "defence", label: "Goalkeeper saves", help: "1 point per 3 saves.", min: 0, max: 2, step: 0.1, def: 1, kind: "mult" },
  // Bonus & cards
  { key: "bonus", group: "extras", label: "Bonus points", help: "Expected bonus from the player's own bonus rate.", min: 0, max: 2, step: 0.1, def: 1, kind: "mult" },
  { key: "cards", group: "extras", label: "Cards & goals conceded", help: "Yellow cards and −1 per 2 goals conceded. 0 ignores them.", min: 0, max: 2, step: 0.1, def: 1, kind: "mult" },
  // Form & data
  { key: "fplForm", group: "form", label: "Recent FPL form", help: "Tilt towards players with high FPL form (points per game, last 30 days) against others in their position. 0 = ignore (the model uses xG, not points).", min: -1, max: 1, step: 0.05, def: 0, kind: "tilt" },
  { key: "ict", group: "form", label: "FPL ICT index", help: "Tilt towards players with a high ICT index (influence, creativity, threat).", min: -1, max: 1, step: 0.05, def: 0, kind: "tilt" },
  { key: "thisSeason", group: "form", label: "This season vs last season", help: "Positive trusts this season's xG and xA per 90 over last season's; negative the reverse. Attack only.", min: -1, max: 1, step: 0.05, def: 0, kind: "tilt" },
  // Crowd, risk & value
  { key: "crowd", group: "crowd", label: "Follow transfer trends", help: "The model's small adjustment from ownership and this week's transfers in/out.", min: 0, max: 3, step: 0.1, def: 1, kind: "mult" },
  { key: "differential", group: "crowd", label: "Template ↔ differential", help: "Positive favours low-owned players (to climb); negative favours highly owned ones (to protect rank).", min: -1, max: 1, step: 0.05, def: 0, kind: "tilt" },
  { key: "upside", group: "crowd", label: "Ceiling ↔ floor", help: "Positive favours players who can haul (wide outcome range); negative favours steady returners.", min: -1, max: 1, step: 0.05, def: 0, kind: "tilt" },
  { key: "value", group: "crowd", label: "Points per £m", help: "Positive favours cheaper players for the same projection (value picks).", min: 0, max: 1, step: 0.05, def: 0, kind: "tilt" },
  { key: "priceRise", group: "crowd", label: "Price rises", help: "Adds a little for players likely to rise in price (team value).", min: 0, max: 2, step: 0.1, def: 0, kind: "tilt" },
  // Engine
  { key: "selfCorrect", group: "engine", label: "Self-correction", help: "Point Taken scales projections by how they've done against actual points (by position and level). Off uses the raw model.", min: 0, max: 1, step: 1, def: 1, kind: "toggle" },
];

export type Dials = Record<DialKey, number>;
export const DEFAULT_DIALS = Object.fromEntries(DIALS.map((d) => [d.key, d.def])) as Dials;

/** Values clamped to each dial's range; unknown keys dropped (models arrive from the browser). */
export function cleanDials(input: unknown): Dials {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_DIALS };
  for (const d of DIALS) {
    const v = Number(src[d.key]);
    if (Number.isFinite(v)) out[d.key] = Math.min(d.max, Math.max(d.min, v));
  }
  return out;
}

export type Preset = { id: string; name: string; blurb: string; dials: Partial<Dials> };

// Presets: well-known FPL modelling philosophies (FPL Review / solver community, analytics writers, common
// manager styles), expressed as dials. Starting points, not tuned models: score them on the Lab's results.
export const PRESETS: Preset[] = [
  { id: "pt", name: "Point Taken", blurb: "Our model as it is: tuned and checked against actual points.", dials: {} },
  { id: "purist", name: "Underlying-stats purist", blurb: "xG and xA, this season's chances, no FPL form or crowd.", dials: { fplForm: -0.2, thisSeason: 0.3, crowd: 0, scorerOdds: 0.5, ict: 0 } },
  { id: "form", name: "Form chaser", blurb: "Ride the hot streak: recent FPL points and this season count most.", dials: { fplForm: 0.7, thisSeason: 0.6, crowd: 1.5, attackFixtures: 0.7, defFixtures: 0.7 } },
  { id: "fixtures", name: "Fixture merchant", blurb: "Opponents decide everything: easy fixtures, home games.", dials: { attackFixtures: 2.2, defFixtures: 2.2, home: 1.08, fplForm: -0.2 } },
  { id: "bookies", name: "Bookies' favourite", blurb: "Trust the betting markets: scorer odds and line-ups over form.", dials: { scorerOdds: 2.5, lineups: 1.5, fplForm: -0.3, crowd: 0.5 } },
  { id: "template", name: "Template / rank protector", blurb: "Own who everyone owns; safe, nailed, highly owned.", dials: { differential: -0.7, nailed: 1.6, upside: -0.3, crowd: 1.5 } },
  { id: "differential", name: "Differential hunter", blurb: "Climb the ranks: low ownership, high ceilings.", dials: { differential: 0.8, upside: 0.6, crowd: 0.3 } },
  { id: "nailed", name: "Minutes-safe", blurb: "Only players sure to start: doubts and rotation are heavily cut.", dials: { nailed: 2.5, flags: 1.6, news: 1.6, congestion: 2, lineups: 1.4 } },
  { id: "setpiece", name: "Set-piece specialist", blurb: "Penalties, corners and free kicks are where points come from.", dials: { penalties: 2.5, setpieces: 2.8, assists: 1.15 } },
  { id: "regression", name: "Regression believer", blurb: "Long-run numbers beat hot streaks: last season counts, form doesn't.", dials: { thisSeason: -0.5, fplForm: -0.5, upside: -0.2 } },
  { id: "defcon", name: "DefCon grinder", blurb: "Defensive contributions and clean sheets: the 2025/26 rules' edge.", dials: { defcon: 2.5, cleanSheets: 1.3, defFixtures: 1.5, goals: 0.9 } },
  { id: "ceiling", name: "Ceiling captain", blurb: "Big hauls win weeks: attacking returns and upside.", dials: { upside: 0.8, goals: 1.15, assists: 1.1, cleanSheets: 0.8, defcon: 0.6 } },
  { id: "value", name: "Value builder", blurb: "Points per million and rising prices.", dials: { value: 0.6, priceRise: 1.2 } },
  { id: "cs", name: "Clean-sheet stacker", blurb: "Defences and goalkeepers against weak attacks.", dials: { cleanSheets: 1.5, defFixtures: 2, saves: 1.3, goals: 0.85, assists: 0.85 } },
  { id: "raw", name: "Raw model", blurb: "Point Taken without its self-correction: the model before calibration.", dials: { selfCorrect: 0 } },
];

const mean = (a: number[] | undefined, fb = 1) => (a && a.length ? a.reduce((s, v) => s + v, 0) / a.length : fb);
const pow = (b: number, e: number) => Math.pow(Math.max(b, 1e-6), e);

/** League context for relative dials (position averages of form / ICT / price, mean clean-sheet chance per GW). */
export type LabContext = { formAvg: Record<Position, number>; ictAvg: Record<Position, number>; costAvg: Record<Position, number>; pcsAvg: Record<number, number> };

export function labContext(rows: LabRow[]): LabContext {
  const acc = (f: (r: LabRow) => number) => {
    const s: Record<string, [number, number]> = {};
    for (const r of rows) { const k = r.pos; const v = f(r); s[k] = [(s[k]?.[0] ?? 0) + v, (s[k]?.[1] ?? 0) + 1]; }
    return Object.fromEntries((["GK", "DEF", "MID", "FWD"] as Position[]).map((p) => [p, s[p] ? s[p][0] / s[p][1] : 1])) as Record<Position, number>;
  };
  const pcs: Record<number, [number, number]> = {};
  for (const r of rows) for (const p of r.c.p_cs ?? []) pcs[r.gw] = [(pcs[r.gw]?.[0] ?? 0) + p, (pcs[r.gw]?.[1] ?? 0) + 1];
  return {
    formAvg: acc((r) => r.form), ictAvg: acc((r) => r.ict), costAvg: acc((r) => r.cost),
    pcsAvg: Object.fromEntries(Object.entries(pcs).map(([g, [s, n]]) => [g, s / n])),
  };
}

export type LabParts = { app: number; goals: number; assist: number; cs: number; saves: number; defcon: number; bonus: number; ded: number; crowd: number; adj: number };
const sumParts = (p: LabParts) => p.app + p.goals + p.assist + p.cs + p.saves + p.defcon + p.bonus + p.ded + p.crowd + p.adj;

/** A player's projection for one gameweek under the dials: total and its parts. Dials at their defaults return
 *  the stored projection (to rounding). */
export function labXp(r: LabRow, d: Dials, ctx: LabContext): { xp: number; parts: LabParts } {
  const c = r.c;
  const why = c.why ?? {};
  const cal = (c.calibration ?? 1) * (c.level_calibration ?? 1);
  const crowd0 = (c.crowd_pts ?? 0) * cal;
  // Stored parts (already calibrated). Anything x_pts holds beyond the parts (rounding) is kept as-is.
  const rest = r.x.total - (r.x.app + r.x.goals + r.x.assist + r.x.cs + r.x.saves + r.x.defcon + r.x.bonus + r.x.ded + crowd0);
  const p: LabParts = { app: r.x.app, goals: r.x.goals, assist: r.x.assist, cs: r.x.cs, saves: r.x.saves, defcon: r.x.defcon, bonus: r.x.bonus, ded: r.x.ded, crowd: crowd0, adj: Math.abs(rest) < 0.05 ? rest : 0 };

  // --- minutes: one scale on every minutes-driven part ---------------------------------------------------
  let m = 1;
  const ps = Math.max(c.p_start ?? 1, 0.02);
  m *= pow(ps, d.nailed - 1); // nailed > 1: players with a lower start chance lose more
  const fa = why.fpl_avail ?? 1;
  if (fa > 0 && fa < 1) m *= (1 - d.flags * (1 - fa) < 0 ? 0 : 1 - d.flags * (1 - fa)) / fa;
  const av = why.avail ?? fa;
  if (av > 0 && av < fa) m *= Math.max(0, fa - d.news * (fa - av)) / av; // news took fa → av
  const lu = c.f?.lineup as Term;
  if (lu?.term) m *= Math.max(0.02, ps + (d.lineups - 1) * lu.term) / ps;
  const rt = c.f?.return as Term;
  if (rt?.term) m *= Math.max(0.02, ps + (d.returning - 1) * rt.term) / ps;
  const rd = c.rest_days ?? [];
  if (rd.length) {
    const tight = rd.filter((x) => x != null && x <= 3).length / rd.length;
    if (tight) m *= 1 - tight + tight * Math.max(0, 1 - CONGESTION * d.congestion) / (1 - CONGESTION);
  }
  for (const k of ["app", "goals", "assist", "cs", "saves", "defcon", "bonus", "ded"] as const) p[k] *= m;

  // --- attack ----------------------------------------------------------------------------------------------
  const gp = GOAL_PTS[r.pos] * cal * m;
  const term = (t: Term | undefined) => (t && typeof t.term === "number" ? t.term : 0);
  p.goals += (d.penalties - 1) * term(c.f?.penalty) * gp + (d.scorerOdds - 1) * term(c.f?.scorer) * gp;
  p.goals += (d.setpieces - 1) * term(c.f?.setpiece) * ((GOAL_PTS[r.pos] + 3) / 2) * cal * m;
  const atk = pow(mean(c.atk_mult), d.attackFixtures - 1);
  p.goals *= d.goals * atk;
  p.assist *= d.assists * atk;
  if (r.pos === "MID" || r.pos === "FWD") p.bonus *= atk;
  const s = why.season, l = why.last;
  if (d.thisSeason && s?.min && l?.min && s.min >= 270 && l.min >= 270) {
    const now = ((s.xg ?? 0) + (s.xa ?? 0)) / s.min, then = ((l.xg ?? 0) + (l.xa ?? 0)) / l.min;
    if (now > 0 && then > 0) { const t = pow(now / then, d.thisSeason * 0.5); p.goals *= t; p.assist *= t; }
  }

  // --- defence ---------------------------------------------------------------------------------------------
  const pcs = mean(c.p_cs, 0);
  const base = ctx.pcsAvg[r.gw] ?? pcs;
  p.cs *= d.cleanSheets * (pcs > 0 && base > 0 ? pow(pcs / base, d.defFixtures - 1) : 1);
  p.defcon *= d.defcon;
  p.saves *= d.saves;
  p.bonus *= d.bonus;
  p.ded *= d.cards;
  p.app *= d.appearance;
  p.crowd *= d.crowd;

  // --- venue -----------------------------------------------------------------------------------------------
  const opp = c.opponents ?? [];
  if (opp.length && d.home !== 1) {
    const h = opp.filter((o) => !o.startsWith("@")).length / opp.length;
    const v = pow(d.home, h) * pow(1 / d.home, 1 - h);
    for (const k of ["goals", "assist", "cs", "bonus", "defcon", "saves"] as const) p[k] *= v;
  }

  // --- engine: self-correction off = raw model -----------------------------------------------------------
  if (d.selfCorrect < 0.5 && cal > 0) for (const k of Object.keys(p) as (keyof LabParts)[]) p[k] /= cal;

  // --- tilts on the whole projection (relative to the position) -------------------------------------------
  let xp = sumParts(p);
  let tilt = 1;
  if (d.fplForm) tilt *= pow((r.form + 1) / (ctx.formAvg[r.pos] + 1), d.fplForm * 0.5);
  if (d.ict) tilt *= pow((r.ict + 1) / (ctx.ictAvg[r.pos] + 1), d.ict * 0.5);
  if (d.differential) tilt *= Math.exp(d.differential * 0.6 * (0.15 - (why.own ?? 0.15)));
  if (d.value) tilt *= pow(r.cost / (ctx.costAvg[r.pos] || r.cost), -d.value);
  tilt = Math.min(TILT_MAX, Math.max(1 / TILT_MAX, tilt)); // tilts reorder players; they can't invent a haul
  let add = 0;
  const rg = c.range;
  if (d.upside && rg?.p90 != null && rg.p10 != null) add += d.upside * 0.25 * (rg.p90 - rg.p10) * (xp > 0 ? 1 : 0);
  if (d.priceRise && why.price) add += d.priceRise * ((why.price.p_rise ?? 0) - (why.price.p_fall ?? 0)) * 2;
  if (tilt !== 1 || add) {
    const before = xp;
    xp = Math.max(0, xp * tilt + add);
    p.adj += xp - before;
  }
  return { xp, parts: p };
}

/** Rows from the database (projections joined with players) into LabRows. */
export function toLabRow(r: {
  player_id: number; gw: number; x_pts: number | null; x_appearance_pts?: number | null; x_goals_pts?: number | null;
  x_assist_pts?: number | null; x_cs_pts?: number | null; x_saves_pts?: number | null; x_defcon_pts?: number | null;
  x_bonus_pts?: number | null; x_deductions_pts?: number | null; components?: unknown;
}, pl: { position: string; now_cost: number; form: number | string | null; ict_index: number | string | null }): LabRow {
  const n = (v: unknown) => Number(v ?? 0) || 0;
  return {
    id: r.player_id, gw: r.gw, pos: pl.position as Position, cost: n(pl.now_cost), form: n(pl.form), ict: n(pl.ict_index),
    x: { app: n(r.x_appearance_pts), goals: n(r.x_goals_pts), assist: n(r.x_assist_pts), cs: n(r.x_cs_pts), saves: n(r.x_saves_pts),
      defcon: n(r.x_defcon_pts), bonus: n(r.x_bonus_pts), ded: n(r.x_deductions_pts), total: n(r.x_pts) },
    c: (r.components ?? {}) as Components,
  };
}

export const LAB_COLS =
  "player_id, gw, x_pts, x_appearance_pts, x_goals_pts, x_assist_pts, x_cs_pts, x_saves_pts, x_defcon_pts, x_bonus_pts, x_deductions_pts, " +
  "components->calibration, components->level_calibration, components->crowd_pts, components->p_start, components->atk_mult, " +
  "components->p_cs, components->rest_days, components->opponents, components->range, components->f, components->why";

/** A LAB_COLS row (components flattened by the select) back into the shape toLabRow expects. */
export function unflatten(r: Record<string, unknown>) {
  const keys = ["calibration", "level_calibration", "crowd_pts", "p_start", "atk_mult", "p_cs", "rest_days", "opponents", "range", "f", "why"];
  const components = Object.fromEntries(keys.map((k) => [k, r[k]]));
  return { ...(r as unknown as Parameters<typeof toLabRow>[0]), components };
}

// --- decisions: how the optimizer plans with the model (worker optimize.py apply_decisions) -----------------
// Sliders (number settings) and rules (captain, weekly limit, bank, chips). A setting left at its default means
// "Point Taken's usual setting", so only changed ones are stored.
export type DecisionKey = "horizon" | "decay" | "hit_cost" | "ft_value" | "bench" | "chip_scale" | "max_moves" | "min_bank";
export type Decision = { key: DecisionKey; label: string; help: string; min: number; max: number; step: number; def: number; fmt: (v: number) => string };
export const DECISIONS: Decision[] = [
  { key: "horizon", label: "Weeks to plan ahead", help: "How far ahead the plan looks. 0 keeps the weeks you pick on the Transfers page; the season replay scored most at 8.", min: 0, max: 8, step: 1, def: 0, fmt: (v) => (v ? `${v} weeks` : "Your Transfers setting") },
  { key: "decay", label: "Later weeks count", help: "How much a point next week counts against one this week. Lower lives for now; 1 treats every week the same.", min: 0.7, max: 1, step: 0.01, def: 0.9, fmt: (v) => `${Math.round(v * 100)}% per week` },
  { key: "hit_cost", label: "Price of a −4 hit", help: "What the plan charges itself for each extra transfer. Higher means fewer hits. Off follows your play style.", min: 0, max: 12, step: 0.5, def: 0, fmt: (v) => (v ? `${v} pts` : "Play style") },
  { key: "max_moves", label: "Most transfers in a week", help: "Never make more than this many transfers in one week (a Wildcard week is free of this).", min: 0, max: 5, step: 1, def: 0, fmt: (v) => (v ? `${v}` : "No limit") },
  { key: "ft_value", label: "Value of a saved transfer", help: "Points a free transfer still saved at the end of the plan is worth. Higher means it rolls transfers more.", min: 0, max: 3, step: 0.1, def: 0, fmt: (v) => (v ? `${v.toFixed(1)} pts` : "None") },
  { key: "min_bank", label: "Keep money in the bank", help: "Never spend below this, to keep money for a future move.", min: 0, max: 30, step: 5, def: 0, fmt: (v) => (v ? `£${(v / 10).toFixed(1)}m` : "None") },
  { key: "bench", label: "Bench strength", help: "Share of a bench player's points you expect to come on. Higher spends more on the bench.", min: 0, max: 0.4, step: 0.01, def: 0.1, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: "chip_scale", label: "Chip patience", help: "Below 1 plays chips sooner; above 1 waits for a bigger week.", min: 0.5, max: 2, step: 0.05, def: 1, fmt: (v) => (v === 1 ? "Usual" : v < 1 ? `Sooner (×${v.toFixed(2)})` : `Wait for bigger (×${v.toFixed(2)})`) },
];
export const CAPTAIN_RULES = [
  { id: "top", label: "Most points", help: "The highest projection (usual)" },
  { id: "floor", label: "Safest", help: "Favours players with a good bad-week score" },
  { id: "ceiling", label: "Biggest haul", help: "Favours players who can score big" },
  { id: "differential", label: "Differential", help: "Favours captains few others own, to climb ranks" },
] as const;
export type CaptainRule = (typeof CAPTAIN_RULES)[number]["id"];
export const CHIPS = ["Wildcard", "Free Hit", "Bench Boost", "Triple Captain"] as const;
export type Chip = (typeof CHIPS)[number];
/** Per chip: "save" (keep it out of the plan) or the first GW it may be played; absent = whenever it pays. */
export type ChipRules = Partial<Record<Chip, "save" | number>>;
export type Decisions = Partial<Record<DecisionKey, number>> & { captain?: CaptainRule; chips?: ChipRules };

/** Only the decisions changed from their defaults. */
export function cleanDecisions(input: unknown): Decisions {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: Decisions = {};
  for (const d of DECISIONS) {
    const v = Number(src[d.key]);
    if (!Number.isFinite(v)) continue;
    let c = Math.min(d.max, Math.max(d.min, v));
    if (d.key === "hit_cost" && c > 0 && c < 4) c = 4;
    if (d.key === "horizon" || d.key === "max_moves" || d.key === "min_bank") c = Math.round(c);
    if (c !== d.def) out[d.key] = c;
  }
  if (typeof src.captain === "string" && CAPTAIN_RULES.some((r) => r.id === src.captain) && src.captain !== "top") out.captain = src.captain as CaptainRule;
  const chips = (src.chips && typeof src.chips === "object" ? src.chips : {}) as Record<string, unknown>;
  const rules: ChipRules = {};
  for (const c of CHIPS) {
    const v = chips[c];
    if (v === "save") rules[c] = "save";
    else if (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 38) rules[c] = v as number;
  }
  if (Object.keys(rules).length) out.chips = rules;
  return out;
}

export type DecisionPreset = { id: string; name: string; blurb: string; decisions: Decisions };
// Planning styles FPL managers use, as decisions. Starting points: replay them to see how they'd have done.
export const DECISION_PRESETS: DecisionPreset[] = [
  { id: "pt", name: "Point Taken", blurb: "The usual settings, tuned on three replayed seasons.", decisions: {} },
  { id: "long", name: "Long-term planner", blurb: "8 weeks ahead, later weeks count nearly as much.", decisions: { horizon: 8, decay: 0.95, ft_value: 1 } },
  { id: "short", name: "This week first", blurb: "3 weeks ahead, the next one counts most.", decisions: { horizon: 3, decay: 0.8 } },
  { id: "hits", name: "Hit-happy", blurb: "Takes −4s whenever they pay back.", decisions: { hit_cost: 4 } },
  { id: "roll", name: "Roll and bank", blurb: "Rarely takes hits, saves transfers for big moves.", decisions: { hit_cost: 9, ft_value: 2, max_moves: 2 } },
  { id: "steady", name: "One move a week", blurb: "At most one transfer a week, no hits.", decisions: { max_moves: 1, hit_cost: 12 } },
  { id: "chips-early", name: "Chips early", blurb: "Plays chips as soon as they help.", decisions: { chip_scale: 0.6 } },
  { id: "chips-patient", name: "Chips for big weeks", blurb: "Waits for doubles and the biggest weeks.", decisions: { chip_scale: 1.6 } },
  { id: "safe-cap", name: "Safe captain", blurb: "Armband on the most reliable scorer.", decisions: { captain: "floor" } },
  { id: "haul-cap", name: "Haul captain", blurb: "Armband on the biggest ceiling.", decisions: { captain: "ceiling" } },
  { id: "diff-cap", name: "Differential captain", blurb: "Armband on players few others own, to climb.", decisions: { captain: "differential" } },
  { id: "bench", name: "Strong bench", blurb: "Spends more on the bench, for Bench Boost and rotation.", decisions: { bench: 0.25 } },
  { id: "bank", name: "Money in the bank", blurb: "Keeps £1.0m spare for a future move.", decisions: { min_bank: 10 } },
];

/** Plain-language summary of decisions ("8 weeks ahead · Safe captain · Free Hit saved"). */
export function describeDecisions(d: Decisions): string[] {
  const out: string[] = [];
  for (const x of DECISIONS) if (d[x.key] !== undefined) out.push(`${x.label}: ${x.fmt(d[x.key]!)}`);
  if (d.captain) out.push(`Captain: ${CAPTAIN_RULES.find((r) => r.id === d.captain)?.label}`);
  for (const [c, v] of Object.entries(d.chips ?? {})) out.push(v === "save" ? `${c}: saved` : `${c}: not before GW${v}`);
  return out;
}

/** Highest-scoring legal XI (1 GK, 3–5 DEF, 2–5 MID, 1–3 FWD, max 3 per club), no budget: a model's "who it rates". */
export function bestXi<T extends { pos: Position; team: number; xp: number }>(players: T[]): T[] {
  const sorted = [...players].sort((a, b) => b.xp - a.xp);
  const max: Record<Position, number> = { GK: 1, DEF: 5, MID: 5, FWD: 3 };
  const min: Record<Position, number> = { GK: 1, DEF: 3, MID: 2, FWD: 1 };
  const xi: T[] = [];
  const n = (p: Position) => xi.filter((x) => x.pos === p).length;
  const club = (t: number) => xi.filter((x) => x.team === t).length;
  const add = (p: T) => { if (!xi.includes(p) && n(p.pos) < max[p.pos] && club(p.team) < 3) xi.push(p); };
  for (const pos of ["GK", "DEF", "MID", "FWD"] as Position[]) for (const p of sorted) { if (n(pos) >= min[pos]) break; if (p.pos === pos) add(p); }
  for (const p of sorted) { if (xi.length >= 11) break; add(p); }
  return xi.sort((a, b) => ["GK", "DEF", "MID", "FWD"].indexOf(a.pos) - ["GK", "DEF", "MID", "FWD"].indexOf(b.pos) || b.xp - a.xp);
}

export const MAX_MODELS = 3;
