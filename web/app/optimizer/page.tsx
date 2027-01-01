import { withDone } from "@/lib/plan-step";
import { loadLineups, lineupOut } from "@/lib/lineup-status";
import { LineupRisk } from "@/components/lineup-risk";
import { Notes } from "@/components/notes";
import { PlayerLink } from "@/components/player-link";
import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import { MODEL_VERSION, type Position } from "@/lib/supabase";
import { createServerSupabase } from "@/lib/supabase/server";
import { SquadPitch, type SquadPlayer } from "@/components/squad-pitch";
import { opponentLabels } from "@/lib/fixtures";
import { OptimizeControls } from "@/components/optimize-controls";
import { PlayerInfo } from "@/components/player-info";
import { PageHeader } from "@/components/shell";
import { ModelUsed } from "@/components/model-used";
import { chipStatus, chipVerdict } from "@/lib/chips";
import { RECOMMENDED_HORIZON } from "@/lib/horizon";
import { asDials, asRisk, savedCustom, DIALS, styleBlurb, styleLabel, styleOf, type Dials, type Style } from "@/lib/play-style";
import { StyleRecommendation } from "@/components/play-style";
import { StyleVersion, type StyleAlt } from "@/components/style-version";
import { ChasePanel, type ChaseInfo } from "@/components/rival-chase";
import { PlanWeeks } from "@/components/planner";
import { loadPlanData } from "@/lib/planner-data";
import { current, type Chip as PlanChip, type Plan } from "@/lib/planner";
import { ChipBriefLines, briefStatus } from "@/components/chip-brief";
import { chipBrief, chipBriefs, type ChipPlan } from "@/lib/chip-brief";
import { DecisionLines } from "@/components/decision-lines";
import { Paywall, type Locked } from "@/components/paywall";
import { proAccess } from "@/lib/billing";
import { captainLines, chipLines, hitLines, loadMoveInfo, rangeLine, roleLine, rollLines, transferLines, type Info } from "@/lib/move-risk";

export const dynamic = "force-dynamic";

type OptPlayer = {
  fpl_id: number;
  web_name: string;
  position: Position;
  team_short: string;
  now_cost: number;
  xp5: number;
  xpn: number;
  is_start: boolean;
  is_captain: boolean;
  is_vice?: boolean;
  bench_order?: number; // 1 = sub GK, then outfield subs in the order they come on
};

type Move = {
  fpl_id: number;
  web_name: string;
  position: Position;
  team_short: string;
  now_cost: number;
  xp5: number;
};

type PathStep = {
  gw: number;
  in: Move[];
  out: Move[];
  num: number;
  hits: number;
  free: number;
  xi: number;
  added?: number; // projected pts of players in minus players out, over the rest of the plan
  net?: number; // added minus the real hit cost
  chip?: string | null; // the chip played this GW ("Wildcard", "Bench Boost", ...)
};

type Chip = {
  chip: string;
  gw: number;
  gain: number;
  detail: string;
  available: boolean;
  threshold?: number;
  half?: number; // 1 = GW1-19 copy, 2 = GW20-38 copy (each chip comes twice a season)
  gw_type?: string; // "DGW" | "BGW" | "" — set once the season's doubles/blanks are announced
  plan_gw?: number | null; // the week the chip schedule plays it (null = hold)
  play_now?: boolean;
  options?: { gw: number; in?: Move[]; out?: Move[] }[]; // per-week option; a Free Hit's in/out are its team's moves
};

type Transfers = {
  model?: string | null; // Lab model the plan was made with (null = Point Taken's)
  locked?: Locked; // free tier ("best for this week"): the full plan's headline, for the paywall
  out: Move[];
  in: Move[];
  num: number;
  free_transfers: number | null;
  hits: number;
  hit_cost: number;
  path?: PathStep[];
  chips?: Chip[];
  chip_reco?: string;
  planned_pts?: number;
  hold_pts?: number;
  based_on?: number[]; // the squad (element ids) this plan was computed against
  confirmed?: { gw: number; in: { fpl_id: number; web_name: string }[]; out: { fpl_id: number; web_name: string }[]; hits: number } | null; // moves already made in FPL
  sticky?: { gain: number; prev: string; new: string; kept: boolean; moved: { name: string; was: number; now: number }[] } | null; // last plan vs new best
  sell?: Record<string, number>; // selling price of each owned player (tenths of £m)
  fh_kept?: number | null; // Free Hit team kept from the last update: xPts a reshuffle would add
  risk?: { profile: string; dials?: unknown; cost_gw?: number; cost_plan?: number; balanced_captain?: string | null; used?: boolean;
    forced?: boolean; alt?: StyleAlt; chase?: ChaseInfo }; // chase = Chase a rival (worker chase.py) // forced = "Use my style this week"; alt = the style's own squad when it fell back
  forced?: { lock: number[]; ban: number[]; ignored: boolean };
};

const POS_ACCENT: Record<Position, string> = {
  GK: "text-amber-400",
  DEF: "text-emerald-400",
  MID: "text-sky-400",
  FWD: "text-rose-400",
};

const CHIP_STYLE: Record<string, string> = {
  "Triple Captain": "text-violet-400",
  "Bench Boost": "text-amber-400",
  Wildcard: "text-emerald-400",
  "Free Hit": "text-sky-400",
};

// FPL transfers are like-for-like by position (a DEF out ⇒ a DEF in — the squad keeps 2/5/5/3),
// so pair each OUT with an IN of the SAME position rather than by list order.
function pairByPosition(out: Move[], inn: Move[]): [Move, Move | undefined][] {
  const queues = new Map<Position, Move[]>();
  for (const p of inn) {
    const q = queues.get(p.position) ?? [];
    q.push(p);
    queues.set(p.position, q);
  }
  return out.map((o) => [o, queues.get(o.position)?.shift()]);
}

function MovePill({ p, dir, why }: { p: Move; dir: "out" | "in"; why?: string[] }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] ${
        dir === "out"
          ? "bg-rose-500/10 text-rose-300"
          : "bg-emerald-500/10 text-emerald-300"
      }`}
    >
      <span className={`text-[9px] font-bold ${POS_ACCENT[p.position]}`}>{p.position}</span>
      <PlayerLink id={p.fpl_id} name={p.web_name} />
      <PlayerInfo playerId={p.fpl_id} name={p.web_name} why={why} />
    </span>
  );
}

// "Why this move" bullets for a transfer pair, from the plan's own numbers.
function moveWhy(o: Move, inp: Move | null | undefined, gw: number, horizon: number, dir: "out" | "in",
                 info: Map<number, Info>): string[] {
  if (!inp) return [`Sold in GW${gw}`];
  // PS-5: floor / typical / ceiling for both players that week, from the simulated ranges.
  const ranges = [rangeLine(info.get(inp.fpl_id), gw), rangeLine(info.get(o.fpl_id), gw)].filter((x): x is string => !!x);
  const delta = inp.xp5 - o.xp5;
  const priceDiff = (inp.now_cost - o.now_cost) / 10;
  const common = [
    `${inp.web_name} ${inp.xp5.toFixed(1)} pts vs ${o.web_name} ${o.xp5.toFixed(1)} over the next ${horizon} GWs (${delta >= 0 ? "+" : ""}${delta.toFixed(1)})`,
    `Price difference ${priceDiff >= 0 ? "+" : "−"}£${Math.abs(priceDiff).toFixed(1)}m`,
  ];
  return dir === "in"
    ? [`Transfer in for ${o.web_name} in GW${gw}`, ...common, ...ranges]
    : [`Transfer out for ${inp.web_name} in GW${gw}`, ...common, ...ranges];
}

// Bench players who'd start on plain xPts: each outfield bench player paired with the lowest-projected starter he
// could legally replace (formation 1 GK, 3-5 DEF, 2-5 MID, 1-3 FWD), when he projects higher.
const MIN_POS: Record<string, number> = { DEF: 3, MID: 2, FWD: 1 };
const MAX_POS: Record<string, number> = { DEF: 5, MID: 5, FWD: 3 };
function lineupSwaps<P extends { fpl_id: number; position: string; xpn: number; web_name: string }>(starters: P[], bench: P[]): [P, P][] {
  const xi = [...starters];
  const out: [P, P][] = [];
  for (const b of [...bench].filter((p) => p.position !== "GK").sort((x, y) => y.xpn - x.xpn)) {
    const count = (pos: string) => xi.filter((p) => p.position === pos).length;
    const s = xi
      .filter((p) => p.position !== "GK")
      .filter((p) => p.position === b.position || (count(p.position) > MIN_POS[p.position] && count(b.position) < MAX_POS[b.position]))
      .sort((x, y) => x.xpn - y.xpn)[0];
    if (s && b.xpn > s.xpn + 0.05) {
      out.push([b, s]);
      xi.splice(xi.indexOf(s), 1, b);
    }
  }
  return out;
}

const CHIP_KEY: Record<string, PlanChip> = { Wildcard: "wildcard", "Free Hit": "freehit", "Bench Boost": "bboost", "Triple Captain": "3xc" };

/** The optimizer's transfer path as a Planner plan: each week's moves (paired by position) and its planned chip. */
function pathPlan(path: PathStep[], chips: Chip[], base: number): Plan {
  const weeks: Plan["weeks"] = {};
  for (const step of path) {
    // A Free Hit week has no moves in the path (the squad reverts next GW): use the Free Hit team's moves.
    const fh = step.chip === "Free Hit" && !step.num ? chips.find((c) => c.chip === "Free Hit" && c.options?.some((o) => o.gw === step.gw))?.options?.find((o) => o.gw === step.gw) : undefined;
    const moves = (fh ? pairByPosition(fh.out ?? [], fh.in ?? []) : pairByPosition(step.out, step.in)).flatMap(([o, i]) => (i ? [{ out: o.fpl_id, in: i.fpl_id }] : []));
    // The path's own chip is the plan's (it covers both halves' chips; `chips` lists only the current half).
    const chip = step.chip ? CHIP_KEY[step.chip] : undefined;
    if (moves.length || chip) weeks[String(step.gw)] = chip ? { moves, chip } : { moves };
  }
  for (const c of chips) {
    const st = chipStatus(c);
    if ((st === "now" || st === "planned") && c.plan_gw != null && CHIP_KEY[c.chip] && !weeks[String(c.plan_gw)]?.chip) {
      weeks[String(c.plan_gw)] = { ...(weeks[String(c.plan_gw)] ?? { moves: [] }), chip: CHIP_KEY[c.chip] };
    }
  }
  return { base, weeks };
}

/** Transfers has two views: the optimizer's plan (default) and the manual Planner (?view=planner). */
function ViewToggle({ view }: { view: "plan" | "planner" }) {
  const opts = [["plan", "Optimizer plan", "/optimizer"], ["planner", "Planner", "/optimizer?view=planner"]] as const;
  return (
    <div role="tablist" data-tour="planner" className="mt-4 inline-flex rounded-lg border border-border bg-card p-1">
      {opts.map(([k, label, href]) => (
        <Link key={k} href={href} role="tab" aria-selected={view === k} className={`rounded-md px-4 py-1.5 text-sm font-semibold ${view === k ? "bg-grad glow" : "text-muted-foreground hover:text-foreground"}`}>
          {label}
        </Link>
      ))}
    </div>
  );
}

const planStyle = (p: string): Style => (p === "custom" ? "custom" : asRisk(p));

/** PS-5: which of your answers moved the plan away from Balanced, and what the season replays found. */
function BecauseLine({ dials }: { dials: Dials }) {
  const chosen = DIALS.filter(({ key }) => dials[key] !== 0).map(({ key, label, options }) => `${options[dials[key] + 1]} (${label.toLowerCase()})`);
  if (!chosen.length) return null;
  return (
    <Notes label="Why" className="mt-0.5">
      • Because you chose {chosen.join(", ")}. In season replays no style beat Balanced every season, so the cost above is
      what the style trades for its swings.{" "}
      <Link href="/settings#play-style" className="underline underline-offset-2">Change</Link>
    </Notes>
  );
}

export default async function OptimizerPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const view = (await searchParams).view === "planner" ? "planner" : "plan";
  const supabase = await createServerSupabase();
  const { data: authData } = await supabase.auth.getUser();

  if (!authData.user) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <PageHeader title="Transfer optimizer" />
        <p className="mt-4 text-sm text-muted-foreground">
          <Link href="/login" className="text-brand hover:underline">Log in</Link> to plan transfers, captaincy and chips for your own squad.
        </p>
      </main>
    );
  }
  const userId = authData.user.id;
  const { data: runs } = await supabase
    .from("optimizer_runs")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1);
  const run = runs?.[0];

  const { access, state: billing } = await proAccess(supabase);

  if (view === "planner") {
    if (!access) {
      return (
        <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
          <PageHeader title="Transfer planner" />
          <ViewToggle view="planner" />
          <Paywall title="Plan your own moves, week by week" lines={["Try any transfer and see your best XI, captain and points for every week ahead", "Compare your plan with the optimizer's, side by side", "Saved to your account"]} />
        </main>
      );
    }
    const tr = (run?.transfers ?? null) as Transfers | null;
    const [data, { data: saved }] = await Promise.all([
      loadPlanData(supabase, userId, tr?.sell ?? {}, tr?.confirmed),
      supabase.from("planner").select("plan").eq("user_id", userId).maybeSingle(),
    ]);
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <PageHeader title="Transfer planner">
          <ul>
            <li>• Plan your own transfers week by week, starting from your real squad, bank and free transfers</li>
            <li>• Tap a player to sell him and pick a replacement; move to the next week to get another free transfer</li>
            <li>• Projected points pick your best XI and captain each week; transfers beyond the free ones cost −4</li>
            <li>• Saved to your account automatically</li>
          </ul>
        </PageHeader>
        <ViewToggle view="planner" />
        <div className="mt-5">
          {data ? (
            <PlanWeeks
              data={data}
              done={tr?.confirmed?.in?.length && tr.confirmed.gw === data.gws[0] ? { gw: tr.confirmed.gw, label: tr.confirmed.out.map((o, i) => `${o.web_name} → ${tr.confirmed?.in[i]?.web_name ?? "?"}`).join(", "), n: tr.confirmed.in.length } : undefined}
              initial={current((saved?.plan as Plan | undefined) ?? null, data.gws)}
              editable
              userId={userId}
              optimizerPlan={tr?.path ? pathPlan(tr.path, tr.chips ?? [], data.gws[0]) : undefined}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Sync your team first (Settings) so the planner knows your squad.</p>
          )}
        </div>
      </main>
    );
  }

  // How many upcoming gameweeks we have projections for = the max plan horizon the user can pick.
  // Shrinks as the season progresses ("gameweeks left").
  const [{ data: gwMax }, { data: gwMin }] = await Promise.all([
    supabase.from("projections").select("gw").eq("model_version", MODEL_VERSION).order("gw", { ascending: false }).limit(1),
    supabase.from("projections").select("gw").eq("model_version", MODEL_VERSION).order("gw", { ascending: true }).limit(1),
  ]);
  const maxGw = (gwMax?.[0]?.gw as number | undefined) ?? null;
  const minGw = (gwMin?.[0]?.gw as number | undefined) ?? null;
  const maxHorizon = maxGw != null && minGw != null ? Math.max(1, Math.min(maxGw - minGw + 1, 38)) : 5;

  if (!run) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <PageHeader title="Transfer optimizer" />
        <p className="mt-4 text-sm text-muted-foreground">
          No plan yet. Pick a horizon and optimize your current squad — it runs in the cloud and
          appears here in a minute or two.
        </p>
        <ViewToggle view="plan" />
        <OptimizeControls initialHorizon={RECOMMENDED_HORIZON} maxHorizon={maxHorizon} userId={userId} lastComputedAt={null} />
      </main>
    );
  }

  const squad = (run.suggested_squad ?? []) as OptPlayer[];
  const { data: prof } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
  const style = styleOf(asDials(prof?.style_dials, asRisk(prof?.risk)));
  const transfers = (run.transfers ?? null) as Transfers | null;
  // Lock / ban (migration 0026; separate query so a missing column doesn't lose the risk profile above).
  const { data: lb } = await supabase.from("profiles").select("plan_lock, plan_ban").eq("id", userId).maybeSingle();
  const lbIds = [...((lb?.plan_lock as number[] | null) ?? []), ...((lb?.plan_ban as number[] | null) ?? [])];
  const { data: lbNames } = lbIds.length ? await supabase.from("players").select("fpl_id, web_name").in("fpl_id", lbIds) : { data: [] };
  const nameOf = new Map((lbNames ?? []).map((p) => [p.fpl_id as number, p.web_name as string]));
  const pinned = (ids: number[] | null) => (ids ?? []).map((id) => ({ id, name: nameOf.get(id) ?? `#${id}` }));

  // Staleness: the optimizer runs on a schedule (and after a team change), NOT live on this page.
  // Compare the user's current squad to the one the plan was computed against; if they differ, the
  // plan predates the change and we warn rather than show stale transfers.
  const { data: teamRows } = await supabase
    .from("user_team_state")
    .select("picks, chips_available")
    .eq("user_id", userId)
    .order("gw", { ascending: false })
    .limit(1);
  const currentIds = ((teamRows?.[0]?.picks ?? []) as { element: number }[])
    .map((p) => p.element)
    .sort((a, b) => a - b);
  const basedOn = (transfers?.based_on ?? []).slice().sort((a, b) => a - b);
  const stale =
    basedOn.length > 0 &&
    currentIds.length > 0 &&
    (currentIds.length !== basedOn.length || currentIds.some((id, i) => id !== basedOn[i]));
  const horizon = (run.horizon as number | null) ?? 5;
  const { data: nextDl } = await supabase.from("gw_deadlines").select("gw").gt("deadline", new Date().toISOString()).order("deadline").limit(1);
  const nextGw = (nextDl?.[0]?.gw as number | undefined) ?? null;
  // Free tier (migration 0030): only this week's moves. A run made during a trial that just ended can still hold
  // the full plan until the next refresh (≤2h): show only its first week then too.
  const free = !access;
  const locked = free ? (transfers?.locked ?? null) : null;
  const chipReco = free ? null : ((run.chip_reco as string | null) ?? transfers?.chip_reco ?? null);
  const path = free ? (transfers?.path ?? []).slice(0, 1) : (transfers?.path ?? null);
  const chips = free ? [] : (transfers?.chips ?? null);
  const nextChips = free ? [] : chipBriefs((transfers ?? {}) as ChipPlan).filter((b) => b.opens);
  const usedChips = (chips ?? []).filter((c) => !c.available).map((c) => c.chip);
  const hasSpecialGw = (chips ?? []).some((c) => c.gw_type === "DGW" || c.gw_type === "BGW");

  const toSP = (p: OptPlayer): SquadPlayer => ({
    fpl_id: p.fpl_id,
    web_name: p.web_name,
    position: p.position,
    team_short: p.team_short,
    now_cost: p.now_cost,
    status: statusOf.get(p.fpl_id) ?? "a",
    is_captain: p.is_captain,
    is_vice_captain: !!p.is_vice,
    xp_next: p.xpn,
    xp_horizon: p.xp5,
    ownership: ownership.get(p.fpl_id) ?? null,
    // Benching risk with its reason (lib/bench-risk.ts); FPL-flagged players are shown by the name bar instead.
    risk: (statusOf.get(p.fpl_id) ?? "a") === "a" ? (info.get(p.fpl_id)?.byGw.get(pitchGw)?.benchRisk ?? null) : null,
    lineupOut: lineupOut(lineups, p.fpl_id),
    why: p.is_start
      ? ["Starts: among the highest projections for his slot within the squad rules"]
      : [`Bench${p.bench_order ? ` #${p.bench_order}` : ""}: covers a starter; the order is who comes on first`],
  });

  const { data: ownRows } = await supabase
    .from("players")
    .select("fpl_id, selected_by_percent, status")
    .in("fpl_id", squad.map((p) => p.fpl_id));
  const ownership = new Map((ownRows ?? []).map((r) => [r.fpl_id as number, Number(r.selected_by_percent ?? 0)]));
  const statusOf = new Map((ownRows ?? []).map((r) => [r.fpl_id as number, r.status as string | null]));

  const starters = squad.filter((p) => p.is_start);
  const bench = squad.filter((p) => !p.is_start).sort((a, b) => (a.bench_order ?? 9) - (b.bench_order ?? 9));
  // A play style picks the XI on its own values (floor, ceiling, ownership), so a benched player can out-project a
  // starter. Name each such swap and its cost, so the pitch never looks like it ignores xPts.
  const styleSwaps = transfers?.risk && transfers.risk.profile !== "balanced" && transfers.risk.used !== false ? lineupSwaps(starters, bench) : [];
  const byPos = (pos: Position) => starters.filter((p) => p.position === pos).map(toSP);
  const cost = squad.reduce((s, p) => s + p.now_cost, 0) / 10;
  const captain = squad.find((p) => p.is_captain);
  const vice = squad.find((p) => p.is_vice);
  const gain = run.expected_gain as number | null;

  // This week = moves already made in FPL (marked done) + anything the plan adds (lib/plan-step.ts).
  const thisWeek = withDone(path?.[0] ?? null, transfers?.confirmed);
  const isDone = (id: number) => !!thisWeek?.doneIds.includes(id);
  const pitchGw = thisWeek?.gw ?? run.gw;
  // For the strategy line under each buy: the plan's first-week bench, and the week it plays Bench Boost.
  const benchIds = new Set(bench.map((p) => p.fpl_id));
  const bboostGw = (chips ?? []).find((c) => c.chip === "Bench Boost" && ["now", "planned"].includes(chipStatus(c)) && c.plan_gw != null)?.plan_gw ?? null;
  const planGws = (path ?? []).map((s) => s.gw);
  const moveIds = [...new Set([...squad.map((p) => p.fpl_id), ...(path ?? []).flatMap((s) => [...s.in, ...s.out].map((m) => m.fpl_id))])];
  const [opponentsByGw, planData, info, lineups] = await Promise.all([
    opponentLabels(supabase, [pitchGw]),
    loadPlanData(supabase, userId, transfers?.sell ?? {}, transfers?.confirmed, horizon), // same weeks as the plan's horizon
    loadMoveInfo(supabase, moveIds, planGws.length ? planGws : [pitchGw]),
    loadLineups(supabase, pitchGw, squad.map((p) => p.fpl_id)), // predicted XIs: NOT IN XI markers + Line-up risk
  ]);
  const restFrom = (gw: number) => planGws.filter((g) => g >= gw);
  // The best other starter by next-GW projection: the captain's closest alternative.
  const altCaptain = starters.filter((p) => !p.is_captain).sort((a, b) => b.xpn - a.xpn)[0]?.fpl_id ?? null;
  const opponents = opponentsByGw[pitchGw] ?? {};
  const thisWeekHit =
    thisWeek == null
      ? null
      : thisWeek.hits > 0
        ? `−${thisWeek.hits * 4} pt hit`
        : "within free transfers";

  const stats = [
    { label: "Squad cost (selling prices)", value: `£${cost.toFixed(1)}m` },
    {
      label: `Planned (${horizon} GW)`,
      value: transfers?.planned_pts != null ? `${transfers.planned_pts.toFixed(0)} pts` : "—",
      sub: transfers?.hold_pts != null ? `vs ${transfers.hold_pts.toFixed(0)} holding` : undefined,
    },
    { label: "Captain (GW)", value: captain?.web_name ?? "—", sub: vice ? `vice ${vice.web_name}` : undefined },
    {
      label: "This week",
      value: thisWeek ? `${thisWeek.num} transfer${thisWeek.num === 1 ? "" : "s"}` : "—",
      sub: thisWeekHit ?? undefined,
    },
  ];

  // Plain-English rationale for the plan, built from the run itself (no LLM — every line traces to a
  // number the model produced), so the "why" is transparent.
  const rationale: string[] = [
    `Planning over the next ${horizon} gameweek${horizon === 1 ? "" : "s"} — nearer gameweeks count for more (later ones are discounted as less certain).`,
  ];
  const st = transfers?.sticky;
  if (st) {
    // Why this week's advice changed since the last update, or why it didn't (worker optimize._prev_week0).
    const moved = st.moved.map((m) => `${m.name} ${m.was.toFixed(1)} → ${m.now.toFixed(1)} xPts`).join(", ");
    rationale.unshift(
      st.kept
        ? `Plan held: the last plan (${st.prev}) is still within 1 pt of the newest best option (${st.new}, ${st.gain >= 0 ? "+" : ""}${st.gain.toFixed(1)}), so it wasn't changed for a near-tie.`
        : `Plan changed from ${st.prev} to ${st.new}: worth +${st.gain.toFixed(1)} pts over the plan${moved ? `, because projections moved (${moved})` : ""}.`,
    );
  }
  const done = transfers?.confirmed;
  if (done?.in?.length) {
    // The user said they made these in FPL (This week card): the plan starts from the squad after them.
    rationale.unshift(
      `Already made in FPL for GW${done.gw}: ${done.out.map((o, i) => `${o.web_name} → ${done.in[i]?.web_name ?? "?"}`).join(", ")}. It counts as this week\u2019s transfer below; the plan checks for anything else worth doing from your new squad.`,
    );
  }
  if (thisWeek && thisWeek.doneIds.length && !thisWeek.extra) {
    rationale.push(`Your transfer this week is done in FPL. Nothing else is worth a transfer from your new squad, so no more moves.`);
  } else if (thisWeek && thisWeek.num > 0) {
    rationale.push(
      thisWeek.added != null && thisWeek.net != null
        ? `${thisWeek.num} transfer${thisWeek.num === 1 ? "" : "s"} this week: incoming players project ${thisWeek.added >= 0 ? "+" : ""}${thisWeek.added.toFixed(1)} pts over the outgoing ones across the plan${thisWeek.hits > 0 ? `, minus the −${thisWeek.hits * 4} hit` : " (no hit)"} = net ${thisWeek.net >= 0 ? "+" : ""}${thisWeek.net.toFixed(1)}.`
        : thisWeek.hits > 0
          ? `${thisWeek.num} transfer${thisWeek.num === 1 ? "" : "s"} this week including a −${thisWeek.hits * 4} hit.`
          : `${thisWeek.num} transfer${thisWeek.num === 1 ? "" : "s"} this week, all within your free transfers.`,
    );
  } else if (thisWeek) {
    rationale.push(`No transfer this week — your squad is already best for now, so roll the free transfer for later.`);
  }
  if (gain != null) {
    rationale.push(
      `Net effect: ${gain >= 0 ? "+" : ""}${gain.toFixed(1)} xPts versus simply holding your current squad across the horizon.`,
    );
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title={free ? "Best for this week" : "Transfer optimizer"} right={<ModelUsed name={transfers?.model} />}>
        <Notes label="How the optimizer works">
        {free ? (
          <ul>
            <li>• Your best moves this week using only your free transfers (never a hit), and your captain</li>
            <li>• Valued over the next {horizon} gameweeks against keeping your squad as it is</li>
            <li>• Pro plans every week ahead together: when to transfer, roll, take a hit and play each chip</li>
          </ul>
        ) : (
        <ul>
          <li>• A plan for your squad over the next {horizon} gameweeks</li>
          <li>• Which week to transfer, when to roll a free transfer, when a −4 hit pays off</li>
          <li>• Follows every FPL rule: budget, 2/5/5/3, max 3 per club, valid formation</li>
          <li>
            • Differs from <span className="text-foreground">Best XI</span> (one gameweek only); set the horizon to 1
            to compare
          </li>
          <li>• Every move, captain and chip shows why it&apos;s recommended and its risks; tap the i for the full numbers</li>
        </ul>
        )}
        </Notes>
      </PageHeader>
      <ViewToggle view="plan" />
      {thisWeek ? (
        // The answer first (usage audit 2026-12-28): this GW's moves, captain and chip, before the style and
        // horizon controls. The full plan, reasons and risks follow below.
        <div className="mt-4 rounded-xl border border-brand/40 bg-card px-4 py-3">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">GW{pitchGw}: what to do</div>
          <ul className="mt-1.5 space-y-1 text-sm">
            <li>
              <span className="text-muted-foreground">Transfers: </span>
              {thisWeek.chip === "Wildcard" || thisWeek.chip === "Free Hit"
                ? `Play your ${thisWeek.chip} (the full squad is below)`
                : thisWeek.num > 0
                  ? pairByPosition(thisWeek.out, thisWeek.in).map(([o, i]) => `${o.web_name} → ${i?.web_name ?? "?"}${isDone(o.fpl_id) ? " ✓ done in FPL" : ""}`).join(", ") +
                    (thisWeek.doneIds.length && !thisWeek.extra ? " · no more transfers" : "") +
                    (thisWeek.hits > 0 ? ` (−${thisWeek.hits * 4} hit)` : "") +
                    (thisWeek.net != null && thisWeek.extra ? `, net ${thisWeek.net >= 0 ? "+" : ""}${thisWeek.net.toFixed(1)} pts` : "")
                  : `None: roll it (${Math.min(5, (thisWeek.free ?? 0) + 1)} free next GW)`}
            </li>
            <li><span className="text-muted-foreground">Captain: </span>{captain?.web_name ?? "—"}{vice ? <span className="text-muted-foreground"> · vice {vice.web_name}</span> : null}</li>
            <li><span className="text-muted-foreground">Chip: </span>{thisWeek.chip ? `Play ${thisWeek.chip}` : "None this week"}</li>
          </ul>
          {stale ? <p className="mt-1.5 text-xs text-amber-300">Your squad changed since this plan: a fresh one is on its way.</p> : null}
        </div>
      ) : null}
      {billing?.trial && billing.trial_until ? (
        <p className="mt-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs">
          Pro trial: every feature is unlocked until{" "}
          <b><LocalTime at={billing.trial_until} show="date" weekday /></b>.{" "}
          <Link href="/pricing" className="text-brand hover:underline">Keep Pro</Link>
        </p>
      ) : null}

      {free ? (
        <Paywall
          title="Unlock your full transfer plan"
          locked={locked}
          lines={["Every week ahead planned together: transfers, rolls, hits and chips", "Lock or ban players and choose your play style", "Planner, rivals deep-dive and plan-change alerts"]}
        />
      ) : (
      <>
      <StyleRecommendation dials={asDials(prof?.style_dials, asRisk(prof?.risk))} />
      <OptimizeControls
        initialHorizon={horizon}
        maxHorizon={maxHorizon}
        userId={userId}
        lastComputedAt={(run.created_at as string | null) ?? null}
        style={style}
        customStyle={savedCustom(prof?.style_dials, asRisk(prof?.risk))}
        lock={pinned(lb?.plan_lock as number[] | null)}
        ban={pinned(lb?.plan_ban as number[] | null)}
        chips={(teamRows?.[0]?.chips_available as string[] | null) ?? []}
        activeChip={prof?.active_chip_gw === nextGw ? ((prof?.active_chip as string | null) ?? null) : null}
        skipChip={(() => {
          const k = authData.user.user_metadata?.chip_skip as { gw?: number; chip?: string } | null | undefined;
          return k?.gw === nextGw ? (k.chip ?? null) : null;
        })()}
        chipPlan={transfers?.chips ?? []}
        nextGw={nextGw}
      />
      </>
      )}
      {transfers?.forced?.ignored ? (
        <p className="mt-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          Your locks and bans left no legal squad (budget, 3 per club or positions), so this plan ignores them. Remove one and re-plan.
        </p>
      ) : null}

      {stale && (
        <div className="mt-5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <span className="text-xs font-medium uppercase tracking-wide text-amber-400">Plan out of date</span>
          <ul className="mt-0.5 space-y-0.5 text-sm text-amber-700 dark:text-amber-300">
            <li>• Your squad changed since this plan was computed</li>
            <li>• The transfers below still refer to your previous team</li>
            <li>• A fresh plan runs automatically within a minute or two, and every 2 hours: reload then</li>
          </ul>
        </div>
      )}

      <div className="mt-5" data-tour="plan-weeks">
        <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Your squad week by week (the optimizer&apos;s transfers applied)
        </div>
        {planData && path ? (
          <PlanWeeks
            data={planData}
            done={thisWeek?.doneIds.length ? { gw: thisWeek.gw, label: (transfers?.confirmed?.out ?? []).map((o, i) => `${o.web_name} → ${transfers?.confirmed?.in[i]?.web_name ?? "?"}`).join(", "), n: transfers?.confirmed?.in.length ?? 0 } : undefined}
            initial={pathPlan(path, chips ?? [], planData.gws[0])}
            week0={stale ? null : {
              start: starters.map((p) => p.fpl_id),
              bench: bench.map((p) => p.fpl_id),
              cap: captain?.fpl_id ?? null,
              vice: vice?.fpl_id ?? null,
              pts: 0,
            }}
            chipNotes={Object.fromEntries(
              (chips ?? []).filter((c) => ["now", "planned"].includes(chipStatus(c)) && c.plan_gw != null).map((c) => [c.plan_gw as number, `${c.chip} planned`]),
            )}
          />
        ) : (
          <>
            <SquadPitch gk={byPos("GK")} def={byPos("DEF")} mid={byPos("MID")} fwd={byPos("FWD")} bench={bench.map(toSP)} opponents={opponents} gw={pitchGw} hits={thisWeek?.hits} />
            <LineupRisk
              l={lineups}
              rows={squad.map((p) => ({ id: p.fpl_id, name: p.web_name, role: (path?.[0]?.in ?? []).some((m) => m.fpl_id === p.fpl_id) ? "buy" : p.is_start ? "starter" : "bench" }))}
            />
          </>
        )}
      </div>
      {styleSwaps.length > 0 && transfers?.risk ? (
        <ul className="mt-3 space-y-0.5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-300">
          {styleSwaps.map(([b, s]) => (
            <li key={b.fpl_id}>
              • <PlayerLink id={b.fpl_id} name={b.web_name} /> ({b.xpn.toFixed(1)} xPts) is benched for <PlayerLink id={s.fpl_id} name={s.web_name} /> ({s.xpn.toFixed(1)}) by your {styleLabel(planStyle(transfers.risk!.profile))} play style
              (safer floor or lower ownership): −{(b.xpn - s.xpn).toFixed(1)} xPts this GW. Start {b.web_name} in FPL to go by xPts alone.
            </li>
          ))}
        </ul>
      ) : null}

      {gain != null && (
        <div data-tour="plan-gain" className="mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
          <span className="text-lg font-semibold text-emerald-400">
            {gain >= 0 ? "+" : ""}
            {gain.toFixed(1)} xPts
          </span>{" "}
          <span className="text-sm text-muted-foreground">
            projected over the next {horizon} GWs vs simply holding your current squad (net of any hits).
          </span>
          {transfers?.risk && transfers.risk.profile !== "balanced" && (transfers.risk.used === false || transfers.risk.forced) ? (
            <StyleVersion
              label={styleLabel(planStyle(transfers.risk.profile))}
              alt={transfers.risk.alt}
              costGw={transfers.risk.cost_gw ?? 0}
              costPlan={transfers.risk.cost_plan ?? 0}
              forced={!!transfers.risk.forced}
              userId={userId}
              lastComputedAt={(run.created_at as string | null) ?? null}
            />
          ) : transfers?.risk && transfers.risk.profile !== "balanced" && transfers.risk.cost_plan != null ? (
            <div className="mt-1 text-xs text-muted-foreground">
              • {styleLabel(planStyle(transfers.risk.profile))} plan: {styleBlurb(planStyle(transfers.risk.profile)).toLowerCase()}; costs{" "}
              {Math.max(0, transfers.risk.cost_gw ?? 0).toFixed(1)} expected pts this GW and {Math.max(0, transfers.risk.cost_plan).toFixed(1)} over the plan vs Balanced
              {transfers.risk.balanced_captain ? ` (Balanced would captain ${transfers.risk.balanced_captain})` : ""}
              <BecauseLine dials={asDials(transfers.risk.dials, "balanced")} />
            </div>
          ) : null}
          {transfers?.risk?.chase ? <ChasePanel c={transfers.risk.chase} /> : null}
          {transfers?.fh_kept != null ? (
            <div className="mt-1 text-xs text-muted-foreground">
              • Free Hit team kept from the last update: a fresh pick would add {transfers.fh_kept.toFixed(2)} expected pts, under the
              0.3 that&apos;s worth redoing your FPL changes for.
            </div>
          ) : null}
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-2xl border border-border bg-card px-4 py-3">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{s.label}</div>
            <div className="mt-1 break-words text-lg font-semibold">{s.value}</div>
            {s.sub ? <div className="text-xs text-muted-foreground">{s.sub}</div> : null}
          </div>
        ))}
      </div>

      {chipReco && (
        <div className="mt-5 rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-3">
          <span className="text-xs font-medium uppercase tracking-wide text-violet-300">Chip timing</span>
          <div className="mt-0.5 text-sm">{chipReco}</div>
        </div>
      )}

      <div data-tour="plan-why" className="mt-5 rounded-2xl border border-border bg-card px-4 py-3">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Why this plan</span>
        <ul className="mt-1.5 space-y-1 text-sm text-muted-foreground">
          {rationale.slice(0, 2).map((r, i) => (
            <li key={i} className="flex gap-2">
              <span className="mt-0.5 text-emerald-400">•</span>
              <span>{r}</span>
            </li>
          ))}
        </ul>
        {rationale.length > 2 ? (
          <Notes label={`${rationale.length - 2} more reason${rationale.length === 3 ? "" : "s"}`} className="mt-1">
            <ul className="text-sm">
              {rationale.slice(2).map((r, i) => <li key={i}>• {r}</li>)}
            </ul>
          </Notes>
        ) : null}
        <div className="mt-3 space-y-2.5 border-t border-border/60 pt-3">
          {captain ? <DecisionLines label={`Captain: ${captain.web_name}`} lines={captainLines(captain.fpl_id, pitchGw, altCaptain, info)} /> : null}
          {vice ? <DecisionLines label={`Vice: ${vice.web_name}`} lines={captainLines(vice.fpl_id, pitchGw, null, info, true)} /> : null}
          {thisWeek && thisWeek.num === 0 && !stale ? (
            <DecisionLines label="Roll the transfer" lines={rollLines(starters.map((p) => p.fpl_id), thisWeek.gw, Math.min(5, thisWeek.free + 1), info)} />
          ) : null}
        </div>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        {/* Transfer path */}
        <section data-tour="transfers">
          <div className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {free ? "This week" : "Transfer path"}
          </div>
          {path && path.length > 1 ? (
            <p className="mb-2 text-xs text-muted-foreground">Only GW{path[0].gw} is advice to act on now. Later weeks are provisional: they show where the plan is heading and can change as news and projections move.</p>
          ) : null}
          {path && path.length > 0 ? (
            <ol className="space-y-2">
              {path.map((p0, si) => { const step = si === 0 && thisWeek ? thisWeek : { ...p0, doneIds: [] as number[], extra: p0.num }; return (
                <li
                  key={step.gw}
                  className={`flex flex-col gap-1.5 rounded-lg border bg-card px-3 py-2 ${si > 0 ? "border-dashed border-border/50" : "border-border/50"}`}
                >
                  <div className="flex items-center justify-between">
                    {/* Later weeks are provisional: they're re-planned every refresh as projections move. A no-churn rule
                        (optimize.CHURN_GWS) was tested instead and lost 103 pts over three replayed seasons, so it's off. */}
                    <span className="text-sm font-semibold">GW{step.gw}{si > 0 ? <span className="ml-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">provisional</span> : null}</span>
                    <span className="text-xs text-muted-foreground">
                      {step.num === 0
                        ? step.chip ? step.chip : `roll · ${Math.min(5, step.free + 1)} FT next GW`
                        : `${step.num} transfer${step.num === 1 ? "" : "s"}${
                            step.hits > 0 ? ` · −${step.hits * 4}` : ""
                          }${step.doneIds.length ? (step.extra ? ` · ${step.num - step.extra} done in FPL` : " · done in FPL") : step.net != null ? ` · net ${step.net >= 0 ? "+" : ""}${step.net.toFixed(1)}` : ""}`}
                    </span>
                  </div>
                  {step.num > 0 && (
                    <div className="flex flex-col gap-2">
                      {pairByPosition(step.out, step.in).map(([o, inp]) => (
                        <div key={o.fpl_id} className="flex flex-col gap-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <MovePill p={o} dir="out" why={step.doneIds.includes(o.fpl_id) ? ["Already made in FPL"] : moveWhy(o, inp, step.gw, horizon, "out", info)} />
                            <span className="text-muted-foreground">→</span>
                            {inp ? <MovePill p={inp} dir="in" why={step.doneIds.includes(o.fpl_id) ? ["Already made in FPL"] : moveWhy(o, inp, step.gw, horizon, "in", info)} /> : null}
                            {step.doneIds.includes(o.fpl_id) ? <span className="text-[11px] font-semibold text-emerald-300">✓ done in FPL</span> : null}
                          </span>
                          {inp && !step.doneIds.includes(o.fpl_id) ? (() => {
                            const role = roleLine(inp.fpl_id, step.gw, info, { bench: step.gw === pitchGw && benchIds.has(inp.fpl_id), bboost: bboostGw });
                            return role ? <p className="text-xs leading-snug text-muted-foreground"><span className="font-semibold text-foreground">Strategy: </span>{role}</p> : null;
                          })() : null}
                          {inp && !step.doneIds.includes(o.fpl_id) ? <DecisionLines lines={transferLines(o.fpl_id, inp.fpl_id, step.gw, restFrom(step.gw), info)} /> : null}
                        </div>
                      ))}
                      {step.hits > 0 && step.extra > 0 ? (
                        <div className="rounded-md border border-rose-500/30 bg-rose-500/5 px-2 py-1.5">
                          <DecisionLines
                            label={`The −${step.hits * 4} hit`}
                            lines={hitLines(step.out.map((m) => m.fpl_id), step.in.map((m) => m.fpl_id), step.hits, restFrom(step.gw), info)}
                          />
                        </div>
                      ) : null}
                    </div>
                  )}
                </li>
              ); })}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">No transfer path (run --plan).</p>
          )}
        </section>

        {/* Chip timing */}
        <section>
          <div className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Chip windows
          </div>
          {chips && chips.length > 0 ? (
            <ul className="space-y-2">
              {usedChips.length ? <li className="text-sm text-muted-foreground">• Already used this half: {usedChips.join(", ")}</li> : null}
              {chips.filter((c) => c.available).map((c) => {
                const status = chipStatus(c), v = chipVerdict(c);
                const brief = chipBrief(c as unknown as NonNullable<ChipPlan["chips"]>[number], (transfers ?? {}) as ChipPlan);
                const isBest = status === "now" || status === "planned";
                return (
                  <li
                    key={`${c.chip}-${c.half ?? 1}`}
                    className={`rounded-lg border px-3 py-2 ${
                      isBest ? "border-emerald-500/40 bg-emerald-500/5" : "border-border/50 bg-card"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`text-sm font-semibold ${CHIP_STYLE[c.chip] ?? ""}`}>
                        {c.chip}
                        {c.half === 2 ? (
                          <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">GW20–38 set</span>
                        ) : null}
                        <span
                          className={`ml-1.5 text-[10px] font-normal ${status === "now" ? "font-bold text-emerald-300" : "text-muted-foreground"}`}
                        >
                          {v.call}
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
                        {c.gw_type === "DGW" || c.gw_type === "BGW" ? (
                          <span
                            className={`rounded px-1 py-0.5 text-[9px] font-bold tracking-wide ${
                              c.gw_type === "DGW"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-amber-500/15 text-amber-300"
                            }`}
                            title={c.gw_type === "DGW" ? "Double Gameweek" : "Blank Gameweek"}
                          >
                            {c.gw_type}
                          </span>
                        ) : null}
                        <span>
                          {brief && v.none ? "" : v.week}
                        </span>
                      </span>
                    </div>
                    {brief ? <ChipBriefLines b={brief} className="mt-1" /> : isBest ? (
                      <div className="mt-1">
                        <DecisionLines lines={chipLines(c, pitchGw, bench.map((p) => p.fpl_id), captain?.fpl_id ?? null, info)} />
                      </div>
                    ) : <div className="mt-0.5 text-xs text-muted-foreground">{c.detail}</div>}
                  </li>
                );
              })}
              {nextChips.length ? <li className="pt-1 text-sm font-semibold">Next set · from GW{nextChips[0].opens} <span className="font-normal text-muted-foreground">(an early look)</span></li> : null}
              {nextChips.map((b) => (
                <li key={`next-${b.chip}`} className="rounded-lg border border-border/50 bg-card px-3 py-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <span className={`text-sm font-semibold ${CHIP_STYLE[b.chip] ?? ""}`}>{b.chip}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">{briefStatus(b)}</span>
                  </div>
                  <ChipBriefLines b={b} className="mt-1" />
                </li>
              ))}
            </ul>
          ) : free ? (
            <p className="text-sm text-muted-foreground">Chip timing is part of Pro: when to play Wildcard, Free Hit, Bench Boost and Triple Captain{locked?.chips ? ` (${locked.chips} chip${locked.chips === 1 ? "" : "s"} planned for you)` : ""}.</p>
          ) : (
            <p className="text-sm text-muted-foreground">No chip analysis (run --plan).</p>
          )}
        </section>
      </div>

      <Notes label="About these projections"><ul>
        <li>• Projections span the next {horizon} GWs</li>
        {hasSpecialGw ? (
          <li>• Double/Blank gameweeks in this window are flagged above: doubles suit Bench Boost and Triple Captain, blanks suit Free Hit</li>
        ) : (
          <>
            <li>• No Double or Blank gameweeks are scheduled yet</li>
            <li>• They appear in the second half as fixtures move for cup ties, and are flagged automatically</li>
          </>
        )}
      </ul></Notes>
    </main>
  );
}
