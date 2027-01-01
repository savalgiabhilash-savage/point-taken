import { chipStatus, chipVerdict, type ChipVerdictInput } from "@/lib/chips";
import { effectiveState, type Done } from "@/lib/my-state";
import { chipFacts, type ChipPlan } from "@/lib/chip-brief";
import { proAccess } from "@/lib/billing";
import { createServerSupabase } from "@/lib/supabase/server";

// FPL's availability flag in words, so the assistant never reads a code (or a low projection) as an injury.
const AVAIL: Record<string, string> = {
  a: "available (no injury flag)", d: "doubtful (flagged)", i: "injured (flagged)", s: "suspended",
  u: "unavailable (left club / on loan)", n: "not in squad",
};
const availability = (s: string | null | undefined) => AVAIL[s ?? ""] ?? s ?? "unknown";
import { MODEL_VERSION } from "@/lib/supabase";

// Tools the grounded assistant can call. Each reads live data from Supabase and returns compact
// JSON — the model may only cite what these return, never invent numbers.
const r1 = (n: number) => Math.round(n * 10) / 10;

type SB = Awaited<ReturnType<typeof createServerSupabase>>;

async function nextGw(sb: SB): Promise<number | null> {
  const { data } = await sb
    .from("projections")
    .select("gw")
    .eq("model_version", MODEL_VERSION)
    .order("gw", { ascending: true })
    .limit(1);
  return data?.[0]?.gw ?? null;
}

async function projForGw(sb: SB, gw: number): Promise<Map<number, number>> {
  const { data } = await sb
    .from("projections")
    .select("player_id, x_pts")
    .eq("model_version", MODEL_VERSION)
    .eq("gw", gw)
    .range(0, 999);
  const m = new Map<number, number>();
  for (const row of data ?? []) m.set(row.player_id, row.x_pts ?? 0);
  return m;
}

// What the model already knows about a player's minutes and news for one GW (projections.components): start
// chance, expected minutes, the predicted line-up, how FPL's flag and news articles moved it, and the likely range.
type Comp = {
  p_start?: number; exp_minutes?: number; p_60?: number; opponents?: string[]; n_fixtures?: number;
  lineup?: [boolean, number] | null; range?: { p10: number; p50: number; p90: number; p_haul?: number; p_blank?: number };
  why?: { recent_starts?: number; recent_games?: number; fpl_avail?: number; news_adj?: number; return?: unknown };
};
const pct = (x: number | undefined) => (x == null ? null : `${Math.round(x * 100)}%`);
function playing(c: Comp | undefined) {
  if (!c) return null;
  const w = c.why ?? {};
  return {
    start_chance: pct(c.p_start),
    expected_minutes: c.exp_minutes != null ? Math.round(c.exp_minutes) : null,
    plays_60_chance: pct(c.p_60),
    recent_starts: w.recent_games != null ? `${w.recent_starts ?? 0} of last ${w.recent_games} games` : null,
    predicted_lineup: c.lineup ? (c.lineup[0] ? "named in the predicted XI" : "left out of the predicted XI") : "not published yet for this GW",
    fpl_flag_effect: w.fpl_avail != null && w.fpl_avail < 1 ? `FPL's flag cuts his availability to ${pct(w.fpl_avail)}` : "none",
    news_articles_effect: w.news_adj ? `recent news moved his start chance (${w.news_adj > 0 ? "up" : "down"})` : "none",
    opponents: c.opponents ?? [],
    likely_range_pts: c.range ? { floor_p10: c.range.p10, typical: c.range.p50, ceiling_p90: c.range.p90, haul_10plus: pct(c.range.p_haul), blank_chance: pct(c.range.p_blank) } : null,
  };
}

export const TOOLS = [
  {
    name: "list_top_players",
    description:
      "List the highest projected-points (xPts) players for the upcoming gameweek, optionally filtered by position, max price, or minimum ownership. Use this for 'best players', 'budget picks', captaincy shortlists, and transfer targets.",
    input_schema: {
      type: "object",
      properties: {
        position: { type: "string", enum: ["GK", "DEF", "MID", "FWD"], description: "Filter to one position" },
        max_price: { type: "number", description: "Maximum price in £m, e.g. 8.0" },
        min_ownership: { type: "number", description: "Minimum ownership %, e.g. 10" },
        limit: { type: "integer", description: "How many to return (default 10, at most 30)" },
      },
    },
  },
  {
    name: "get_player",
    description:
      "Look up one player by name: projected xPts (next GW and next 5 GWs), price, ownership, FPL's availability flag and news text, recent news articles (source, date, summary), and how the model sees his minutes: start chance, expected minutes, recent starts, predicted line-up, and his likely points range. Use for any question about a specific player, including 'will he start / play 90'.",
    input_schema: {
      type: "object",
      properties: { name: { type: "string", description: "Player name or partial name" } },
      required: ["name"],
    },
  },
  {
    name: "get_my_team",
    description:
      "Get the user's current 15-man squad with each player's projected xPts, start chance, expected minutes and FPL news, plus their bank and free transfers. Use for any question about the user's own team.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "get_optimizer_plan",
    description:
      "Get the optimizer's recommendation for the user's team: recommended captain, this-week transfers, the multi-week transfer path, chip timing, and expected points gain. Use this for 'what should I do', transfers, hits, and chip questions.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "get_chip_case",
    description:
      "The full case behind each chip call, the same facts the Chips page shows: why that gameweek, the fixtures targeted, where the gain comes from, every week compared, the cost, the risks and what would change the call. Call it, after get_optimizer_plan, for any question about why, when or whether to play a chip. Pass chip to compare that chip's other weeks in detail.",
    input_schema: {
      type: "object",
      properties: { chip: { type: "string", enum: ["Wildcard", "Free Hit", "Bench Boost", "Triple Captain"], description: "Only this chip, with the reasons for and against every week" } },
    },
  },
  {
    name: "get_best_xi",
    description:
      "Get the best possible XI for the upcoming gameweek, either within a £100m budget ('capped') or with no budget ('uncapped'). Use for 'best team this week' / 'dream team' questions.",
    input_schema: {
      type: "object",
      properties: { variant: { type: "string", enum: ["capped", "uncapped"], description: "Default 'capped'" } },
    },
  },
];

export async function runTool(name: string, input: unknown, userId = "me", client?: SB): Promise<unknown> {
  const sb = client ?? (await createServerSupabase());
  const args = (input ?? {}) as Record<string, unknown>;

  if (name === "list_top_players") {
    const gw = await nextGw(sb);
    if (gw == null) return { error: "No projections available yet." };
    const proj = await projForGw(sb, gw);
    const { data: players } = await sb
      .from("players")
      .select("fpl_id, web_name, position, now_cost, selected_by_percent, status, team:teams(short_name)");
    // "u" = left the club / on loan: not pickable, so never a transfer target.
    let rows = (players ?? []).filter((p) => p.status !== "u").map((p) => ({
      name: p.web_name,
      team: (p.team as { short_name?: string } | null)?.short_name ?? "?",
      position: p.position,
      price: r1((p.now_cost ?? 0) / 10),
      ownership: p.selected_by_percent,
      availability: availability(p.status),
      xpts_next: r1(proj.get(p.fpl_id) ?? 0),
    }));
    const pos = args.position as string | undefined;
    const maxPrice = args.max_price as number | undefined;
    const minOwn = args.min_ownership as number | undefined;
    if (pos) rows = rows.filter((r) => r.position === pos);
    if (typeof maxPrice === "number") rows = rows.filter((r) => r.price <= maxPrice);
    if (typeof minOwn === "number") rows = rows.filter((r) => (r.ownership ?? 0) >= minOwn);
    rows.sort((a, b) => b.xpts_next - a.xpts_next);
    const limit = Math.min(30, Math.max(1, Math.floor(Number(args.limit) || 10))); // bounded: one answer, one credit
    return { gameweek: gw, players: rows.slice(0, limit) };
  }

  if (name === "get_player") {
    // Letters (any script), spaces, hyphens, apostrophes and dots only: the name goes into a PostgREST filter.
    const q = String(args.name ?? "").replace(/[^\p{L}\s.'-]/gu, "").trim();
    if (!q) return { error: "No name given." };
    // FPL's short name ("Wirtz") or full name ("Florian Wirtz"); if neither holds the whole query, try each
    // word, longest first (a user may type "Florian Wirtz" or just "Florian").
    const find = (term: string) =>
      sb
        .from("players")
        .select("fpl_id, web_name, full_name, position, now_cost, selected_by_percent, status, news, chance_of_playing_next_round, team:teams(short_name)")
        .or(`web_name.ilike.%${term}%,full_name.ilike.%${term}%`)
        .order("selected_by_percent", { ascending: false })
        .limit(10);
    let { data: matches } = await find(q);
    for (const word of q.split(/\s+/).filter((w) => w.length >= 3).sort((a, b) => b.length - a.length)) {
      if (matches?.length) break;
      ({ data: matches } = await find(word));
    }
    // Typos ("Mbuemo" for Mbeumo, from the user or the model): the closest real name, if it's close enough.
    let fuzzyFrom: string | null = null;
    if (!matches?.length) {
      const { data: all } = await sb.from("players").select("fpl_id, web_name, full_name, selected_by_percent");
      const best = closestName(q, (all ?? []) as { web_name: string; full_name: string | null; selected_by_percent: number | null }[]);
      if (best) {
        ({ data: matches } = await find(best.web_name));
        fuzzyFrom = q;
      }
    }
    if (!matches?.length)
      return { error: `No player matching "${q}" in this season's FPL game: he may have left the Premier League or the name is spelt differently. Don't describe him from memory.` };
    // Several players can share a name (two Palmers): prefer an exact name match, then the most-owned,
    // and tell the model about the others so it can ask or switch.
    const lower = q.toLowerCase();
    const p = matches.find((m) => m.web_name.toLowerCase() === lower || (m.full_name ?? "").toLowerCase() === lower) ?? matches[0];
    const others = matches
      .filter((m) => m.fpl_id !== p.fpl_id)
      .map((m) => `${m.web_name} (${(m.team as { short_name?: string } | null)?.short_name ?? "?"}, £${r1((m.now_cost ?? 0) / 10)}m)`);
    const gw = await nextGw(sb);
    const proj = gw != null ? await projForGw(sb, gw) : new Map<number, number>();
    const { data: allProj } = gw != null
      ? await sb
          .from("projections")
          .select("x_pts")
          .eq("model_version", MODEL_VERSION)
          .eq("player_id", p.fpl_id)
          .gte("gw", gw)
          .lt("gw", gw + 5)
      : { data: [] as { x_pts: number | null }[] };
    const xp5 = r1((allProj ?? []).reduce((s, x) => s + (x.x_pts ?? 0), 0));
    const since = new Date(Date.now() - 14 * 864e5).toISOString();
    const [{ data: news }, { data: compRow }] = await Promise.all([
      sb
        .from("player_news")
        .select("source, url, published_at:at, sentiment, headline:detail, summary:title")
        .eq("player_id", p.fpl_id)
        .eq("kind", "article")
        .gte("at", since)
        .order("at", { ascending: false })
        .limit(3),
      gw != null
        ? sb.from("projections").select("components").eq("model_version", MODEL_VERSION).eq("player_id", p.fpl_id).eq("gw", gw).limit(1)
        : Promise.resolve({ data: [] as { components: Comp }[] }),
    ]);
    return {
      name: p.web_name,
      team: (p.team as { short_name?: string } | null)?.short_name ?? "?",
      position: p.position,
      price: r1((p.now_cost ?? 0) / 10),
      ownership: p.selected_by_percent,
      availability: availability(p.status),
      xpts_next: r1(proj.get(p.fpl_id) ?? 0),
      xpts_next5: xp5,
      fpl_news: (p.news as string | null) || "none",
      fpl_chance_of_playing: p.chance_of_playing_next_round != null ? `${p.chance_of_playing_next_round}%` : "not set (no flag)",
      next_gw: playing(compRow?.[0]?.components as Comp | undefined),
      news_articles_last_14_days: news?.length ? news : "none found",
      other_matches: others.length ? others : undefined,
      matched_from: fuzzyFrom ? `"${fuzzyFrom}" matched to ${p.web_name} (closest name)` : undefined,
    };
  }

  if (name === "get_my_team") {
    const { data: st } = await sb
      .from("user_team_state")
      .select("*")
      .eq("user_id", userId)
      .order("gw", { ascending: false })
      .limit(1);
    const team = st?.[0];
    if (!team?.picks) return { error: "No team has been synced yet." };
    const gw = await nextGw(sb);
    const proj = gw != null ? await projForGw(sb, gw) : new Map<number, number>();
    const { data: runs } = await sb
      .from("optimizer_runs")
      .select("gw, suggested_squad, transfers->chip_played, transfers->confirmed")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1);
    // The squad, bank and free transfers after any moves done in FPL (lib/my-state.ts), as every screen shows them.
    const eff = effectiveState(
      { squad: (team.picks as { element: number }[]).map((p) => p.element), bank: team.bank ?? 0, ft: team.free_transfers ?? null },
      (runs?.[0] as { confirmed?: Done } | undefined)?.confirmed,
    );
    const swapIn = new Map(eff.doneOut.map((o, k) => [o, eff.doneIn[k]]));
    const picks = (team.picks as { element: number; position: number; is_captain?: boolean }[])
      .map((pk) => (swapIn.has(pk.element) ? { ...pk, element: swapIn.get(pk.element)!, is_captain: false } : pk));
    const ids = picks.map((p) => p.element);
    const { data: players } = await sb
      .from("players")
      .select("fpl_id, web_name, position, now_cost, status, news, team:teams(short_name)")
      .in("fpl_id", ids);
    const { data: comps } = gw != null
      ? await sb.from("projections").select("player_id, components->p_start, components->exp_minutes").eq("model_version", MODEL_VERSION).eq("gw", gw).in("player_id", ids)
      : { data: [] as { player_id: number; p_start: number; exp_minutes: number }[] };
    const compBy = new Map((comps ?? []).map((c) => [c.player_id as number, c as { p_start?: number; exp_minutes?: number }]));
    const byId = new Map((players ?? []).map((p) => [p.fpl_id, p]));
    const squad = picks.map((pick) => {
      const p = byId.get(pick.element);
      return {
        name: p?.web_name ?? String(pick.element),
        team: (p?.team as { short_name?: string } | null)?.short_name ?? "?",
        position: p?.position,
        price: r1((p?.now_cost ?? 0) / 10),
        xpts_next: r1(proj.get(pick.element) ?? 0),
        availability: availability(p?.status),
        fpl_news: (p?.news as string | null) || undefined,
        start_chance: pct(compBy.get(pick.element)?.p_start),
        expected_minutes: compBy.get(pick.element)?.exp_minutes != null ? Math.round(compBy.get(pick.element)!.exp_minutes!) : null,
        starting: pick.position <= 11,
        is_captain: !!pick.is_captain,
      };
    });
    // Free Hit already activated for this GW (Optimizer "Chip played"): the team that plays this week is the plan's
    // one-week Free Hit squad, not the saved squad above (which comes back next GW).
    const run = runs?.[0] as { gw: number; suggested_squad: { fpl_id: number; web_name: string; position: string; team_short: string; now_cost: number; is_start: boolean; is_captain: boolean }[] | null; chip_played: string | null } | undefined;
    const fh = run?.chip_played === "Free Hit" && run.gw === gw && run.suggested_squad?.length
      ? run.suggested_squad.map((p) => ({
          name: p.web_name,
          team: p.team_short,
          position: p.position,
          price: r1((p.now_cost ?? 0) / 10),
          xpts_next: r1(proj.get(p.fpl_id) ?? 0),
          starting: p.is_start,
          is_captain: p.is_captain,
        }))
      : null;
    return {
      gameweek: gw,
      bank: r1((eff.bank ?? 0) / 10),
      free_transfers: eff.ft,
      ...(eff.doneIn.length ? { done_in_fpl: "The user has already made this GW's transfers in FPL; squad, bank and free_transfers include them." } : {}),
      ...(fh && gw != null
        ? {
            note: `Free Hit is active for GW${gw}: free_hit_team is the team that plays this week (the app's one-week squad). squad is the user's saved team, which comes back in GW${gw + 1}. Judge this week on free_hit_team.`,
            free_hit_team: fh,
          }
        : {}),
      squad,
    };
  }

  if (name === "get_optimizer_plan") {
    const { data } = await sb
      .from("optimizer_runs")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1);
    const run = data?.[0];
    if (!run) return { error: "No optimizer run available yet." };
    const t = (run.transfers ?? {}) as Record<string, unknown>;
    const squad = (run.suggested_squad ?? []) as { web_name: string; is_captain?: boolean }[];
    // Free tier (migration 0030): the assistant sees only what the user's own screens show, i.e. this week's
    // no-hit moves and captain. The multi-week path and chip timing are Pro.
    if (!(await proAccess(sb)).access) {
      return {
        plan: "free (best for this week)",
        note: "The user is on the free plan: only this week's best moves on free transfers and the captain are available. The multi-week transfer plan and chip timing are Pro features (Pricing page); don't guess them.",
        gameweek: run.gw,
        recommended_captain: squad.find((p) => p.is_captain)?.web_name ?? null,
        this_week_transfers: (t.num as number) ?? 0,
        transfers_out: ((t.out as { web_name: string }[]) ?? []).map((p) => p.web_name),
        transfers_in: ((t.in as { web_name: string }[]) ?? []).map((p) => p.web_name),
        pro_plan_gain_pts: (t.locked as { plan_gain?: number } | undefined)?.plan_gain ?? null,
      };
    }
    return {
      gameweek: run.gw,
      // Which projection model the plan was made with: the user's own Model Lab model, or Point Taken's. Say so
      // when quoting the plan, e.g. "with your model 'Fixture merchant'".
      model: (t.model as string | null | undefined) ?? "Point Taken",
      model_decisions: t.rules ?? null,
      recommended_captain: squad.find((p) => p.is_captain)?.web_name ?? null,
      // The whole plan's projected points over the horizon minus holding the current squad with no transfers. Not a
      // captaincy or single-week figure.
      plan_gain_vs_no_transfers_pts: run.expected_gain,
      chip_recommendation: run.chip_reco,
      this_week_transfers: (t.num as number) ?? 0,
      transfers_out: ((t.out as { web_name: string }[]) ?? []).map((p) => p.web_name),
      transfers_in: ((t.in as { web_name: string }[]) ?? []).map((p) => p.web_name),
      // The app's chip verdict (lib/chips.ts): the same call the Optimizer, Chips and This week screens show.
      // The user's play style (Safe / Balanced / Bold) the plan was made with, and its cost vs Balanced.
      play_style: (t.risk as { profile?: string } | undefined)?.profile ?? "balanced",
      play_style_cost: t.risk ?? null,
      chip_this_gw: (t.chip_now as string | null | undefined) ?? null,
      chip_already_activated_by_user: (t.chip_played as string | null | undefined) ?? null,
      chip_schedule: ((t.chips as (ChipVerdictInput & { gain: number; gw_type?: string })[]) ?? []).map((c) => {
        const status = chipStatus(c); // now = play this GW · planned = play in planned_gw, not now · keep for later · used
        // A used chip has no week or value to report (the what-if numbers the optimizer still computes for it misled
        // answers into "used in GW18").
        if (status === "used") return { chip: c.chip, status };
        return { chip: c.chip, status: status === "hold" ? chipVerdict(c).call.toLowerCase() : status, planned_gw: c.plan_gw ?? null, best_week_in_view: c.gw, gain_if_played_then: c.gain, gameweek_type: c.gw_type || "single" };
      }),
      transfer_path: ((t.path as { gw: number; num: number; hits: number }[]) ?? []).map((s) => ({
        gw: s.gw,
        transfers: s.num,
        hits: s.hits,
      })),
    };
  }

  if (name === "get_chip_case") {
    if (!(await proAccess(sb)).access) return { note: "Chip timing is a Pro feature (Pricing page); don't guess it." };
    const { data } = await sb
      .from("optimizer_runs")
      .select("gw, chips:transfers->chips, chips_next:transfers->chips_next, chip_fixtures:transfers->chip_fixtures, chip_played:transfers->chip_played")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1);
    if (!data?.[0]) return { error: "No optimizer run available yet." };
    return { plan_for_gw: data[0].gw, chips: chipFacts(data[0] as ChipPlan, args.chip as string | undefined) };
  }

  if (name === "get_best_xi") {
    const variant = (args.variant as string) === "uncapped" ? "uncapped" : "capped";
    const { data } = await sb
      .from("gw_predictions")
      .select("*")
      .eq("variant", variant)
      .eq("scored", false)
      .order("gw", { ascending: false })
      .limit(1);
    const pred = data?.[0];
    if (!pred) return { error: "No best-XI prediction available yet." };
    const squad = (pred.squad ?? []) as { web_name: string; position: string; xpn: number; now_cost: number; is_start: boolean; is_captain: boolean }[];
    return {
      gameweek: pred.gw,
      variant,
      predicted_pts: pred.predicted_pts,
      cost: r1(squad.reduce((s, p) => s + p.now_cost, 0) / 10),
      captain: squad.find((p) => p.is_captain)?.web_name ?? null,
      starting_xi: squad
        .filter((p) => p.is_start)
        .map((p) => ({ name: p.web_name, position: p.position, xpts: r1(p.xpn), price: r1(p.now_cost / 10) })),
    };
  }

  return { error: `Unknown tool: ${name}` };
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Edit distance (insertions, deletions, substitutions; a swap of neighbours counts once). */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** The player whose short name, full name or any part of it is nearest the query: at most 1 edit for
 *  names up to 5 letters, 2 for longer. Accents ignored. Ties: FPL's short name beats a part of the full
 *  name, then the most-owned player. */
function closestName<T extends { web_name: string; full_name: string | null; selected_by_percent: number | null }>(
  q: string,
  players: T[],
): T | null {
  const query = fold(q);
  const words = query.split(/\s+/).filter((w) => w.length >= 3);
  let best: T | null = null;
  let bestD = Infinity;
  for (const p of players) {
    const short = fold(p.web_name);
    const names = [short, ...[p.full_name ?? "", ...(p.full_name ?? "").split(/\s+/)].map(fold).filter(Boolean)];
    for (const n of names)
      for (const w of [query, ...words]) {
        const dd = distance(w, n);
        if (dd > (Math.min(w.length, n.length) <= 5 ? 1 : 2)) continue;
        const score = dd + (n === short ? 0 : 0.5) - Number(p.selected_by_percent ?? 0) / 1000;
        if (score < bestD) {
          bestD = score;
          best = p;
        }
      }
  }
  return best;
}
