import Link from "next/link";
import { Crown, Star } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { pageMeta } from "@/lib/seo";
import { mySquadIds } from "@/lib/my-squad";
import { playerHref } from "@/lib/player-slug";
import { fplBootstrap, fplGet, type FplElement } from "@/lib/fpl-public";

export const metadata = pageMeta(
  "/stats",
  "FPL Gameweek Stats, Dream Team & Season Leaders",
  "FPL gameweek stats: average and highest score, most captained, chips played and the Dream Team, plus season leaders for points, goals, assists, bonus, DefCon, xG and more, from the official FPL data.",
);
export const revalidate = 1800;

// What the official game shows about results, from FPL's bootstrap-static and dream-team endpoints (cached 30 min):
// a finished gameweek's summary (average, highest, most captained, chips played, Dream Team) and season leaders.
const POS = ["", "GK", "DEF", "MID", "FWD"];
const CHIPS: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain", manager: "Assistant Manager" };
type Num = (e: FplElement) => number;
const STATS: { key: string; label: string; get: Num; dp?: number }[] = [
  { key: "points", label: "Points", get: (e) => e.total_points },
  { key: "form", label: "Form", get: (e) => Number(e.form), dp: 1 },
  { key: "ppg", label: "Pts per game", get: (e) => Number(e.points_per_game), dp: 1 },
  { key: "value", label: "Pts per £m", get: (e) => e.total_points / (e.now_cost / 10), dp: 1 },
  { key: "goals", label: "Goals", get: (e) => e.goals_scored },
  { key: "assists", label: "Assists", get: (e) => e.assists },
  { key: "xgi", label: "xGI", get: (e) => Number(e.expected_goal_involvements), dp: 2 },
  { key: "cs", label: "Clean sheets", get: (e) => e.clean_sheets },
  { key: "defcon", label: "DefCon", get: (e) => e.defensive_contribution ?? 0 },
  { key: "saves", label: "Saves", get: (e) => e.saves },
  { key: "bonus", label: "Bonus", get: (e) => e.bonus },
  { key: "bps", label: "BPS", get: (e) => e.bps },
  { key: "ict", label: "ICT", get: (e) => Number(e.ict_index), dp: 1 },
  { key: "dream", label: "Dream Teams", get: (e) => e.dreamteam_count },
  { key: "owned", label: "Owned %", get: (e) => Number(e.selected_by_percent), dp: 1 },
];
type Dream = { top_player: { id: number; points: number } | null; team: { element: number; points: number; position: number }[] };

export default async function StatsPage({ searchParams }: { searchParams: Promise<{ gw?: string; sort?: string; pos?: string }> }) {
  const sp = await searchParams;
  const [boot, mine] = await Promise.all([fplBootstrap(), mySquadIds()]);
  if (!boot) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <PageHeader title="Stats" />
        <p className="mt-6 text-sm text-muted-foreground">FPL&apos;s data didn&apos;t load. Try again in a minute.</p>
      </main>
    );
  }
  const finished = boot.events.filter((e) => e.finished);
  const ev = finished.find((e) => e.id === Number(sp.gw)) ?? finished.at(-1);
  const byId = new Map(boot.elements.map((e) => [e.id, e]));
  const team = new Map(boot.teams.map((t) => [t.id, t.short_name]));
  const name = (id: number | null | undefined) => (id ? byId.get(id)?.web_name ?? "—" : "—");
  const dream = ev ? await fplGet<Dream>(`dream-team/${ev.id}/`) : null;
  const dreamXi = (dream?.team ?? []).map((d) => ({ ...d, p: byId.get(d.element) })).filter((d) => d.p).sort((a, b) => a.p!.element_type - b.p!.element_type || b.points - a.points);
  const chips = [...(ev?.chip_plays ?? [])].sort((a, b) => b.num_played - a.num_played);
  const maxChip = Math.max(1, ...chips.map((c) => c.num_played));
  const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}m` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`);

  const stat = STATS.find((s) => s.key === sp.sort) ?? STATS[0];
  const pos = ["GK", "DEF", "MID", "FWD"].indexOf(sp.pos ?? "") + 1;
  const leaders = boot.elements.filter((e) => (!pos || e.element_type === pos) && e.minutes > 0).sort((a, b) => stat.get(b) - stat.get(a)).slice(0, 30);
  const href = (q: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    const all = { gw: sp.gw, sort: sp.sort, pos: sp.pos, ...q };
    for (const [key, v] of Object.entries(all)) if (v) u.set(key, v);
    const s = u.toString();
    return s ? `/stats?${s}` : "/stats";
  };
  const pill = (on: boolean) => `shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${on ? "border-transparent bg-brand text-background" : "border-border bg-card text-muted-foreground hover:text-foreground"}`;
  const tiles = ev
    ? [
        { h: "Average score", v: `${ev.average_entry_score}` },
        { h: "Highest score", v: `${ev.highest_score ?? "—"}` },
        { h: "Top player", v: name(ev.top_element_info?.id), s: ev.top_element_info ? `${ev.top_element_info.points} pts` : undefined },
        { h: "Most captained", v: name(ev.most_captained) },
        { h: "Most transferred in", v: name(ev.most_transferred_in) },
        { h: "Transfers made", v: k(ev.transfers_made) },
      ]
    : [];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Stats">
        <ul>
          <li>• What happened: each finished gameweek and the season leaders, from FPL&apos;s official data</li>
          <li>• Use it to see what the crowd did: their captain, their chips, who they bought</li>
        </ul>
      </PageHeader>

      {ev ? (
        <section className="mt-6 space-y-4">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-2xl">GW{ev.id}</h2>
            <div className="fade-right flex gap-1.5 overflow-x-auto pb-1 pr-8 [scrollbar-width:none]">
              {[...finished].reverse().map((e) => <Link key={e.id} href={href({ gw: String(e.id) })} className={pill(e.id === ev.id)}>GW{e.id}</Link>)}
            </div>
          </div>
          <div data-tour="stats" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {tiles.map((t) => (
              <div key={t.h} className="rounded-xl border border-border bg-card p-3">
                <p className="text-xs text-muted-foreground">{t.h}</p>
                <p className="break-words font-display text-2xl">{t.v}</p>
                {t.s ? <p className="text-xs text-muted-foreground">{t.s}</p> : null}
              </div>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-4">
              <h3 className="flex items-center gap-2 font-display text-lg"><Star className="size-5 text-amber-300" /> Dream Team</h3>
              <p className="text-xs text-muted-foreground">The best XI that week by points</p>
              <ul className="mt-2 space-y-0.5">
                {dreamXi.map((d) => (
                  <li key={d.element}>
                    <Link href={playerHref(d.element, d.p!.web_name)} className={`flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-accent ${mine.has(d.element) ? "bg-brand/10" : ""}`}>
                      <span className="w-8 text-[10px] font-semibold text-muted-foreground">{POS[d.p!.element_type]}</span>
                      <span className="min-w-0 flex-1 truncate"><b>{d.p!.web_name}</b> <span className="text-xs text-muted-foreground">{team.get(d.p!.team)}</span>{dream?.top_player?.id === d.element ? <Crown className="ml-1 inline size-3.5 text-amber-300" aria-label="top player" /> : null}</span>
                      <span className="tabular-nums font-semibold">{d.points}</span>
                    </Link>
                  </li>
                ))}
                {dreamXi.length === 0 ? <li className="px-2 py-1 text-sm text-muted-foreground">Not out yet.</li> : null}
              </ul>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4">
              <h3 className="font-display text-lg">Chips played</h3>
              <p className="text-xs text-muted-foreground">How many managers played each chip</p>
              <ul className="mt-3 space-y-3">
                {chips.map((c) => (
                  <li key={c.chip_name} className="text-sm">
                    <div className="flex justify-between"><span>{CHIPS[c.chip_name] ?? c.chip_name}</span><span className="tabular-nums text-muted-foreground">{k(c.num_played)}</span></div>
                    <div className="mt-1 h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-grad" style={{ width: `${(100 * c.num_played) / maxChip}%` }} /></div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      ) : null}

      <section className="mt-10">
        <h2 className="font-display text-2xl">Season leaders</h2>
        <div className="mt-3 fade-right flex gap-1.5 overflow-x-auto pb-1 pr-8 [scrollbar-width:none]">
          {STATS.map((s) => <Link key={s.key} href={href({ sort: s.key === "points" ? undefined : s.key })} className={pill(s.key === stat.key)}>{s.label}</Link>)}
        </div>
        <div className="mt-2 flex gap-1.5">
          {["All", "GK", "DEF", "MID", "FWD"].map((p) => <Link key={p} href={href({ pos: p === "All" ? undefined : p })} className={pill((p === "All" && !pos) || p === sp.pos)}>{p}</Link>)}
        </div>
        <ol className="mt-3 divide-y divide-border/60 rounded-2xl border border-border bg-card">
          {leaders.map((e, i) => (
            <li key={e.id}>
              <Link href={playerHref(e.id, e.web_name)} className={`flex items-center gap-3 px-3 py-2 text-sm hover:bg-accent ${mine.has(e.id) ? "bg-brand/10" : ""}`}>
                <span className="w-6 text-right tabular-nums text-muted-foreground">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate"><b>{e.web_name}</b> <span className="text-xs text-muted-foreground">{POS[e.element_type]} · {team.get(e.team)} · £{(e.now_cost / 10).toFixed(1)}m</span></span>
                {stat.key !== "points" ? <span className="hidden w-14 text-right text-xs tabular-nums text-muted-foreground sm:block">{e.total_points} pts</span> : null}
                <span className="w-14 text-right font-semibold tabular-nums">{stat.get(e).toFixed(stat.dp ?? 0)}</span>
              </Link>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-xs text-muted-foreground">Top 30 who have played this season. Your players are highlighted. Tap a player for his projections.</p>
      </section>
    </main>
  );
}
