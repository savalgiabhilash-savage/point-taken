import { Notes } from "@/components/notes";
import { createSupabaseServerClient } from "@/lib/supabase";
import { createServerSupabase } from "@/lib/supabase/server";
import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import { ArrowRight, ChevronDown, Crown, Ruler, Target, Trophy, Crosshair } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { isOwner } from "@/lib/current-user";
import { fplBootstrap, fplGet } from "@/lib/fpl-public";

import { pageMeta } from "@/lib/seo";
export const metadata = pageMeta("/accuracy", "FPL Prediction Accuracy", "How Point Taken's FPL projections scored against actual points this season, gameweek by gameweek: errors, top picks and captain hit rate.");
export const dynamic = "force-dynamic";

// Weekly post-mortem: the app's pre-deadline predictions (prediction_log, worker predict.py) scored against the
// points players actually scored (actual points are the only benchmark). Leads with the decisions (top-20 picks vs
// the average player, Best XI vs FPL's average manager, our captain vs the most captained player), then the
// projections (players put in the right order, typical miss), then week by week, then the technical numbers and (owner only) data health in fold-outs.

type LogRow = { gw: number; player_id: number; position: string; predicted_xp: number; actual_pts: number | null; minutes: number | null };
type GwPred = { gw: number; variant: string; predicted_pts: number | null; actual_pts: number | null; scored: boolean; squad: { fpl_id: number; is_captain: boolean }[] | null };

const TOP = 20;
const CALIB_FROM_GW = 6; // GW1-5 logs predate the minutes fix / weren't kept (worker predict.CALIB_FROM_GW)

function rank(xs: number[]): number[] {
  // average ranks for ties
  const idx = xs.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(xs.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2;
    i = j + 1;
  }
  return r;
}

function corr(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
}

type Score = { rmse: number; rho: number; top: number; bias: number };
function score(pred: number[], actual: number[]): Score {
  const n = pred.length;
  const rmse = Math.sqrt(pred.reduce((s, p, i) => s + (p - actual[i]) ** 2, 0) / n);
  const bias = pred.reduce((s, p, i) => s + (p - actual[i]), 0) / n;
  const order = pred.map((p, i) => [p, i] as const).sort((a, b) => b[0] - a[0]).slice(0, TOP);
  const top = order.reduce((s, [, i]) => s + actual[i], 0) / order.length;
  return { rmse, rho: corr(rank(pred), rank(actual)), top, bias };
}

/** Pick any two players who both played: how often the one we projected higher really scored more (ties skipped). */
function rightOrder(pred: number[], actual: number[]): { hit: number; pairs: number } {
  let hit = 0, pairs = 0;
  for (let i = 0; i < pred.length; i++)
    for (let j = i + 1; j < pred.length; j++) {
      if (actual[i] === actual[j] || pred[i] === pred[j]) continue;
      pairs++;
      if ((pred[i] > pred[j]) === (actual[i] > actual[j])) hit++;
    }
  return { hit, pairs };
}

const ago = (iso: string | null | undefined): number | null =>
  iso ? (Date.now() - new Date(iso).getTime()) / 3_600_000 : null;
const fmtAgo = (h: number | null) =>
  h == null ? "never" : h < 1 ? `${Math.round(h * 60)} min ago` : h < 48 ? `${h.toFixed(1)} h ago` : `${(h / 24).toFixed(1)} days ago`;

export default async function AccuracyPage() {
  const sb = createSupabaseServerClient();
  const authed = await createServerSupabase(); // your own plan is private (RLS), so read it as you
  const [{ data: auth }, owner, boot] = await Promise.all([authed.auth.getUser(), isOwner(), fplBootstrap()]);

  const rows: LogRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from("prediction_log")
      .select("gw, player_id, position, predicted_xp, actual_pts, minutes")
      .eq("scored", true)
      .order("gw")
      .order("player_id") // unique order, so pages don't overlap or skip rows
      .range(from, from + 999);
    if (error || !data) break;
    rows.push(...(data as LogRow[]));
    if (data.length < 1000) break;
  }
  const nowIso = new Date().toISOString();
  const [bestRes, lastLog, lastPlan, lastParams, lineups, news, nextDl, lastDl, crowdRes] = await Promise.all([
    sb.from("gw_predictions").select("gw, variant, predicted_pts, actual_pts, scored, squad").order("gw"),
    sb.from("prediction_log").select("updated_at").order("updated_at", { ascending: false }).limit(1),
    owner && auth.user ? authed.from("optimizer_runs").select("created_at").order("created_at", { ascending: false }).limit(1) : Promise.resolve({ data: [] as { created_at: string }[] }),
    sb.from("model_params").select("updated_at").order("updated_at", { ascending: false }).limit(1),
    sb.from("predicted_lineups").select("gw").order("gw", { ascending: false }).limit(1),
    sb.from("news_sentiment").select("id", { count: "exact", head: true }),
    // Pre-deadline run: Supabase requests it ~100 min before each deadline (migration 0011).
    sb.from("gw_deadlines").select("gw, deadline").gt("deadline", nowIso).order("deadline").limit(1),
    sb.from("gw_deadlines").select("gw, dispatched_at").not("dispatched_at", "is", null).order("gw", { ascending: false }).limit(1),
    // R7: the top 1,000 managers' picks per GW (worker experts.py --top, from GW16), most owned first.
    sb.from("top_crowd").select("gw, picks").order("gw"),
  ]);
  const best = (bestRes.data ?? []) as GwPred[];
  // Your own team against FPL's average manager: the honest headline. Your real points each finished GW (hits taken
  // off) from FPL's public history, whether or not you followed our plan.
  const { data: prof } = auth.user ? await authed.from("profiles").select("fpl_entry_id").eq("id", auth.user.id).limit(1) : { data: null };
  const entryId = (prof?.[0]?.fpl_entry_id as number | null | undefined) ?? null;
  const hist = entryId ? await fplGet<{ current: { event: number; points: number; event_transfers_cost: number }[] }>(`entry/${entryId}/history/`, 1800) : null;
  const avgManager = new Map((boot?.events ?? []).filter((e) => e.finished).map((e) => [e.id, e.average_entry_score]));

  const crowdCap = new Map((boot?.events ?? []).filter((e) => e.finished).map((e) => [e.id, e.most_captained]));
  const nameOf = new Map((boot?.elements ?? []).map((e) => [e.id, e.web_name]));
  const topOwned = new Map(((crowdRes.data ?? []) as { gw: number; picks: { id: number }[] | null }[])
    .map((c) => [c.gw, (c.picks ?? []).slice(0, TOP).map((p) => p.id)]));

  const gws = [...new Set(rows.map((r) => r.gw))].sort((a, b) => b - a);
  const perGw = gws.map((gw) => {
    const g = rows.filter((r) => r.gw === gw && r.actual_pts != null);
    const ours = score(g.map((r) => r.predicted_xp), g.map((r) => r.actual_pts as number));
    // The ceiling: the 20 highest actual scorers among the same players.
    const best20 = g.map((r) => r.actual_pts as number).sort((a, b) => b - a).slice(0, TOP);
    const ceiling = best20.reduce((x, y) => x + y, 0) / (best20.length || 1);
    const played = g.filter((r) => (r.minutes ?? 0) > 0);
    const avgPlayer = played.reduce((x, r) => x + (r.actual_pts as number), 0) / (played.length || 1);
    const order = rightOrder(played.map((r) => r.predicted_xp), played.map((r) => r.actual_pts as number));
    const capped = best.find((b) => b.gw === gw && b.variant === "capped" && b.scored);
    // The best legal XI picked after the matches (worker predict.py hindsight_xi): the ceiling for the Best XI.
    const hindsight = best.find((b) => b.gw === gw && b.variant === "hindsight")?.actual_pts ?? null;
    // The top 1,000's 20 most-owned players that week, scored the same way as our top 20 (blank = 0).
    const owned = topOwned.get(gw);
    const pts = new Map(g.map((r) => [r.player_id, r.actual_pts as number]));
    const top1k = owned?.length === TOP ? owned.reduce((x, id) => x + (pts.get(id) ?? 0), 0) / TOP : null;
    // Captain: the Best XI's (fixed before the deadline) against the player most managers captained. Points before doubling.
    const ptsOf = (id: number | null | undefined) => (id == null ? null : g.find((r) => r.player_id === id)?.actual_pts ?? null);
    const capId = capped?.squad?.find((p) => p.is_captain)?.fpl_id, crowdId = crowdCap.get(gw);
    const capPts = ptsOf(capId), crowdPts = ptsOf(crowdId);
    const cap = capPts != null && crowdPts != null
      ? { pts: capPts, crowd: crowdPts, same: capId === crowdId, name: nameOf.get(capId!) ?? "Ours", crowdName: nameOf.get(crowdId!) ?? "the crowd's" } : null;
    return { gw, cap, n: g.length, ours, ceiling, avgPlayer, order, capped, hindsight, top1k, avgMgr: avgManager.get(gw) ?? null };
  });

  // Headline numbers: gameweeks from CALIB_FROM_GW (earlier logs predate the minutes fix).
  const valid = perGw.filter((g) => g.gw >= CALIB_FROM_GW);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
  const top20 = mean(valid.map((g) => g.ours.top));
  const avgPl = mean(valid.map((g) => g.avgPlayer));
  const ceil = mean(valid.map((g) => g.ceiling));
  const order = valid.reduce((a, g) => ({ hit: a.hit + g.order.hit, pairs: a.pairs + g.order.pairs }), { hit: 0, pairs: 0 });
  const orderPct = order.pairs ? (100 * order.hit) / order.pairs : 0;
  const miss = Math.sqrt(mean(valid.map((g) => g.ours.rmse ** 2)));
  const xiWeeks = valid.filter((g) => g.capped?.actual_pts != null && g.avgMgr != null);
  const xiBeat = xiWeeks.filter((g) => (g.capped!.actual_pts as number) > (g.avgMgr as number)).length;
  const xiPts = mean(xiWeeks.map((g) => g.capped!.actual_pts as number));
  const mgrPts = mean(xiWeeks.map((g) => g.avgMgr as number));

  const mine = (hist?.current ?? []).flatMap((h) => {
    const avg = avgManager.get(h.event);
    return avg == null ? [] : [{ gw: h.event, pts: h.points - h.event_transfers_cost, avg }];
  });
  const myDiff = mine.reduce((a, m) => a + m.pts - m.avg, 0);
  const myBeat = mine.filter((m) => m.pts > m.avg).length;
  const myLevel = mine.filter((m) => m.pts === m.avg).length;
  const k1 = valid.filter((g) => g.top1k != null);
  const caps = valid.flatMap((g) => (g.cap ? [g.cap] : []));
  const capSame = caps.filter((c) => c.same).length;
  const capBetter = caps.filter((c) => !c.same && c.pts > c.crowd).length, capWorse = caps.filter((c) => !c.same && c.pts < c.crowd).length;

  const byPos = ["GK", "DEF", "MID", "FWD"].map((pos) => {
    const g = rows.filter((r) => r.position === pos && r.actual_pts != null && r.gw >= CALIB_FROM_GW);
    const pred = g.reduce((s, r) => s + r.predicted_xp, 0) / (g.length || 1);
    const act = g.reduce((s, r) => s + (r.actual_pts as number), 0) / (g.length || 1);
    return { pos, n: g.length, pred, act };
  });

  // Data health (owner only): when each job last wrote, with a warning when it's stale or empty.
  const health = [
    { name: "Pipeline (projections + prediction snapshot)", hours: ago(lastLog.data?.[0]?.updated_at), warnAfter: 5 },
    ...(auth.user ? [{ name: "Your optimizer plan", hours: ago(lastPlan.data?.[0]?.created_at), warnAfter: 5 }] : []),
    { name: "Model learning (weekly re-tune / learned weights)", hours: ago(lastParams.data?.[0]?.updated_at), warnAfter: 24 * 8 },
  ];
  const newsCount = news.count ?? 0;
  const f1 = (x: number) => x.toFixed(1);
  const f2 = (x: number) => x.toFixed(2);
  const f3 = (x: number) => x.toFixed(3);
  const maxBar = Math.max(1, ...valid.map((g) => g.ceiling));

  const picks = [
    { icon: Trophy, big: xiWeeks.length ? `${xiBeat} of ${xiWeeks.length}` : "—", h: "weeks a fresh £100m Best XI beat the average manager", sub: xiWeeks.length ? `${f1(xiPts)} pts a week vs ${f1(mgrPts)}. A test of how well we pick players, not a real team: it ignores transfers, hits and your squad. Your own team vs average is above.` : "Shows once FPL's averages load." },
    { icon: Target, big: `${f1(top20)} pts`, h: "from our top 20 picks, per player", sub: `The average player who played scored ${f1(avgPl)}: our picks scored ${f1(top20 / (avgPl || 1))}× as much. The best possible 20 scored ${f1(ceil)}.${k1.length ? ` Since GW${Math.min(...k1.map((g) => g.gw))}, the 20 players the top 1,000 managers own most scored ${f1(mean(k1.map((g) => g.top1k as number)))} vs our ${f1(mean(k1.map((g) => g.ours.top)))}.` : ""}` },
    { icon: Crown, big: caps.length ? `${f1(mean(caps.map((c) => c.pts)))} pts` : "—", h: "a week from our captain, before doubling", sub: caps.length ? `The player most managers captained scored ${f1(mean(caps.map((c) => c.crowd)))}. Over ${caps.length} weeks we picked the same player in ${capSame}, a better one in ${capBetter} and a worse one in ${capWorse}.` : "Shows once FPL's captain data loads." },
  ];
  const projections = [
    { icon: Crosshair, big: `${Math.round(orderPct)}%`, h: "of player pairs put in the right order", sub: "Take any two players who played: this is how often the one we rated higher really scored more. A coin toss gets 50%." },
    { icon: Ruler, big: `±${f1(miss)}`, h: "points: the typical miss per player", sub: "Football is noisy: one goal is 4–6 points. What counts is ranking players right, above." },
  ];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Accuracy">
        <ul>
          <li>• Every gameweek, our last projections before the deadline against the points players actually scored</li>
          <li>• Nothing is edited afterwards. Season so far, GW{CALIB_FROM_GW} onwards ({valid.length} gameweeks)</li>
        </ul>
      </PageHeader>

      {valid.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">No scored gameweeks yet.</p>
      ) : (
        <>
          <section className="mt-6 rounded-2xl border border-border bg-card p-4">
            <h2 className="font-display text-xl">Your team vs the average manager</h2>
            {mine.length ? (
              <>
                <p className="mt-2 font-display text-4xl tabular-nums">
                  {myDiff > 0 ? "+" : ""}{Math.round(myDiff)} pts
                </p>
                <p className="font-semibold">
                  {myDiff > 0 ? "ahead of" : myDiff < 0 ? "behind" : "level with"} FPL&apos;s average manager over {mine.length} gameweeks ({f1(myDiff / mine.length)} a week)
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  You beat the average in {myBeat} of {mine.length} weeks{myLevel ? `, level in ${myLevel}` : ""}. Your real points after hits, whether or not you followed our plan. {Math.abs(myDiff / mine.length) < 2 ? "Within 2 points a week is close to average: too close to credit or blame the plan yet." : ""}
                </p>
                <p className="mt-2 flex flex-wrap gap-1 text-xs">
                  {mine.slice(-10).map((m) => (
                    <span key={m.gw} className="rounded-md bg-muted px-1.5 py-0.5 tabular-nums">GW{m.gw} {m.pts - m.avg > 0 ? "+" : ""}{m.pts - m.avg}</span>
                  ))}
                </p>
              </>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">{auth.user ? "Link your FPL team (My Team) to see your points against the average manager each week." : "Sign in and link your FPL team to see your points against the average manager each week."}</p>
            )}
          </section>

          {([["Our picks", picks, "md:grid-cols-3"], ["Our projections", projections, "sm:grid-cols-2"]] as const).map(([title, tiles, cols]) => (
            <section key={title} className="mt-6">
              <h2 className="font-display text-xl">{title}</h2>
              <div className={`mt-3 grid gap-3 ${cols}`}>
                {tiles.map((t) => (
                  <div key={t.h} className="rounded-2xl border border-border bg-card p-4">
                    <t.icon className="size-5 text-brand" />
                    <p className="mt-2 font-display text-4xl text-grad">{t.big}</p>
                    <p className="font-semibold">{t.h}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{t.sub}</p>
                  </div>
                ))}
              </div>
            </section>
          ))}

          <section className="mt-8">
            <h2 className="font-display text-xl">Week by week</h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-brand" /> Our top 20, pts per player</span>
              <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-muted-foreground/50" /> Average player</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5 bg-foreground/60" /> Best possible 20</span>
            </p>
            <ul className="mt-3 space-y-2">
              {valid.map((g) => (
                <li key={g.gw}>
                  <Link href={`/accuracy/gw/${g.gw}`} className="group grid grid-cols-[3.2rem_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 hover:border-brand/60">
                    <span className="font-display text-lg">GW{g.gw}</span>
                    <span className="space-y-1">
                      <span className="relative block h-2.5 rounded-full bg-muted">
                        <span className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${(100 * g.ours.top) / maxBar}%` }} />
                        <span className="absolute -inset-y-1 w-0.5 bg-foreground/60" style={{ left: `${(100 * g.ceiling) / maxBar}%` }} />
                      </span>
                      <span className="relative block h-1.5 rounded-full bg-muted">
                        <span className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground/50" style={{ width: `${(100 * g.avgPlayer) / maxBar}%` }} />
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        Top 20 <b className="text-foreground">{f1(g.ours.top)}</b> vs {f1(g.avgPlayer)} average{g.top1k != null ? <>, {f1(g.top1k)} top 1,000&apos;s</> : null}, {f1(g.ceiling)} best
                        {g.capped?.actual_pts != null ? <> · Best XI <b className="text-foreground">{g.capped.actual_pts}</b>{g.avgMgr != null ? <> vs {g.avgMgr} average manager</> : null}{g.hindsight != null ? <>, {g.hindsight} best possible</> : null}</> : null}
                        {g.cap ? <> · Captain {g.cap.name} <b className="text-foreground">{g.cap.pts}</b>{g.cap.same ? ", same as most managers" : <> vs {g.cap.crowdName} {g.cap.crowd}</>}</> : null}
                      </span>
                    </span>
                    <span className="hidden items-center gap-1 text-xs text-brand sm:inline-flex">The card <ArrowRight className="size-3.5" /></span>
                  </Link>
                </li>
              ))}
            </ul>
            <Notes label="About this table" className="mt-2">Tap a gameweek for its card: the Best XI and captain against real points, hits and misses. GW1–5 aren&apos;t shown: GW1 was logged before a minutes fix and GW2–5 weren&apos;t logged.</Notes>
          </section>
        </>
      )}

      <section className="mt-8 space-y-2">
        <details className="group rounded-xl border border-border bg-card">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            The technical numbers <ChevronDown className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-4 px-4 pb-4">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="py-1.5 pr-3 font-medium">GW</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Players</th>
                    <th className="py-1.5 pr-3 text-right font-medium">RMSE</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Rank corr. ρ</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Bias</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Best XI said → got</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Avg manager</th>
                    <th className="py-1.5 text-right font-medium">Best possible XI</th>
                  </tr>
                </thead>
                <tbody>
                  {perGw.map((r) => (
                    <tr key={r.gw} className="border-t border-border/40">
                      <td className="py-1.5 pr-3">GW{r.gw}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{r.n}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{f2(r.ours.rmse)}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{f3(r.ours.rho)}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{r.ours.bias >= 0 ? "+" : ""}{f2(r.ours.bias)}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{r.capped ? `${(r.capped.predicted_pts ?? 0).toFixed(1)} → ${r.capped.actual_pts ?? "—"}` : "—"}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{r.avgMgr ?? "—"}</td>
                      <td className="py-1.5 text-right tabular-nums">{r.hindsight ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <p className="text-sm font-semibold">By position (from GW{CALIB_FROM_GW}), points per player-match</p>
              <ul className="mt-1 grid gap-1 text-sm sm:grid-cols-2">
                {byPos.map((p) => (
                  <li key={p.pos} className="text-muted-foreground"><b className="text-foreground">{p.pos}</b>: said {f2(p.pred)}, got {f2(p.act)} ({p.pred - p.act >= 0 ? "+" : ""}{f2(p.pred - p.act)}), {p.n} cases</li>
                ))}
              </ul>
            </div>
            <ul className="space-y-0.5 text-xs text-muted-foreground">
              <li>• RMSE: the average size of a miss, big misses counting more. Lower is better</li>
              <li>• Rank correlation ρ: how well the order matches, from −1 to 1. Higher is better</li>
              <li>• Bias: above 0 means we projected too high on average</li>
              <li>• Best possible XI: the highest-scoring legal XI picked after the matches (no budget, 3 per club, top scorer captained). Nobody can pick it in advance; it shows how much of each week is luck</li>
            </ul>
          </div>
        </details>

        {owner ? (
          <details className="group rounded-xl border border-border bg-card">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              Data health (only you see this) <ChevronDown className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <ul className="space-y-1 px-4 pb-4 text-sm">
              {health.map((h) => {
                const bad = h.hours == null || h.hours > h.warnAfter;
                return <li key={h.name} className={bad ? "text-amber-600 dark:text-amber-500" : ""}>• {h.name}: {fmtAgo(h.hours)}{bad ? " (stale: check GitHub Actions)" : ""}</li>;
              })}
              <li className={newsCount === 0 ? "text-amber-600 dark:text-amber-500" : ""}>• News items stored: {newsCount}{newsCount === 0 ? " (empty: check Anthropic credits and the fpl-news workflow)" : ""}</li>
              <li>• Predicted line-ups: latest for GW{lineups.data?.[0]?.gw ?? "—"}</li>
              <li>• Next deadline: {nextDl.data?.[0] ? <>GW{nextDl.data[0].gw}, <LocalTime at={nextDl.data[0].deadline as string} weekday /> (pre-deadline run ~100 min before)</> : "unknown"}</li>
              <li>• Last pre-deadline run requested: {lastDl.data?.[0] ? `GW${lastDl.data[0].gw}, ${fmtAgo(ago(lastDl.data[0].dispatched_at))}` : "none yet"}</li>
            </ul>
          </details>
        ) : null}
      </section>
    </main>
  );
}
