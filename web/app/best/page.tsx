import { Notes } from "@/components/notes";
import { PlayerLink } from "@/components/player-link";
import { createSupabaseServerClient, MODEL_VERSION, type Calibration, type GwPrediction } from "@/lib/supabase";
import type { OutcomeRange } from "@/lib/insight";
import { BestSquadTabs } from "@/components/best-squad-tabs";
import { opponentLabels } from "@/lib/fixtures";
import { PageHeader } from "@/components/shell";
import { freeHitVsBest, loadFreeHitTeam } from "@/lib/free-hit";
import { createServerSupabase } from "@/lib/supabase/server";
import { proAccess } from "@/lib/billing";
import { chipBriefs, type ChipBrief, type ChipPlan } from "@/lib/chip-brief";
import { ChipBriefLines, briefStatus } from "@/components/chip-brief";


import { pageMeta } from "@/lib/seo";
export const metadata = pageMeta("/best", "FPL Best XI This Gameweek", "The best FPL team for this gameweek by projected points: the strongest 15, the starting XI and the captain, with how past predictions scored.");
export const dynamic = "force-dynamic";

const POS_ORDER = ["GK", "DEF", "MID", "FWD"];

/** The short case for the signed-in user's chip that matters most now, from their saved plan (Pro). */
async function loadChip(): Promise<ChipBrief | null> {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user || !(await proAccess(sb)).access) return null;
  const { data } = await sb
    .from("optimizer_runs")
    .select("chips:transfers->chips, chips_next:transfers->chips_next, chip_fixtures:transfers->chip_fixtures, chip_played:transfers->chip_played")
    .eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(1);
  return data?.[0] ? chipBriefs(data[0] as ChipPlan)[0] ?? null : null;
}

/** The signed-in user's plan captain (latest optimizer run), so the Best XI's captain isn't mistaken for theirs. */
async function loadMyCaptain(): Promise<string | null> {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return null;
  const { data } = await sb.from("optimizer_runs").select("suggested_squad").eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(1);
  const squad = (data?.[0]?.suggested_squad ?? []) as { web_name: string; is_captain: boolean }[];
  return squad.find((p) => p.is_captain)?.web_name ?? null;
}

// GW1's log predates the minutes fix and GW2-5 weren't logged (same cut as the Accuracy page, worker predict.CALIB_FROM_GW).
const CALIB_FROM_GW = 6;

export default async function BestPage() {
  const supabase = createSupabaseServerClient();

  const [predsRes, calibRes] = await Promise.all([
    supabase.from("gw_predictions").select("*").order("gw", { ascending: false }),
    supabase.from("model_calibration").select("position, n_gws, multiplier"),
  ]);

  // gw_predictions may not exist yet (migration 0003 not applied) — treat as empty.
  const preds = (predsRes.error ? [] : (predsRes.data ?? [])) as GwPrediction[];
  const calib = (calibRes.error ? [] : (calibRes.data ?? [])) as Calibration[];

  const upcomingGw = preds.filter((p) => !p.scored).reduce<number | null>((m, p) => (m == null || p.gw > m ? p.gw : m), null);
  const capped = preds.find((p) => p.gw === upcomingGw && p.variant === "capped") ?? null;
  const uncapped = preds.find((p) => p.gw === upcomingGw && p.variant === "uncapped") ?? null;
  const opponents = upcomingGw != null ? ((await opponentLabels(supabase, [upcomingGw]))[upcomingGw] ?? {}) : undefined;

  // A signed-in user with an active Free Hit sees that team first, from their saved plan.
  const [freeHit, chip, myCap] = await Promise.all([upcomingGw != null ? loadFreeHitTeam(upcomingGw) : null, loadChip(), loadMyCaptain()]);
  const shownIds = [...new Set([freeHit?.squad, capped?.squad, uncapped?.squad].flatMap((s) => (s ?? []).map((p) => p.fpl_id)))];
  const { data: statusRows } = shownIds.length ? await supabase.from("players").select("fpl_id, status").in("fpl_id", shownIds) : { data: [] };
  const statuses = Object.fromEntries((statusRows ?? []).map((r) => [r.fpl_id as number, (r.status as string | null) ?? "a"]));

  // Captain call: the three highest-projected starters with their simulated ranges (worker outcomes.py).
  const capPicks = (capped?.squad ?? []).filter((p) => p.is_start).sort((a, b) => b.xpn - a.xpn).slice(0, 3);
  const capRange = new Map<number, OutcomeRange>();
  if (capPicks.length && upcomingGw != null) {
    const { data } = await supabase
      .from("projections")
      .select("player_id, range:components->range")
      .eq("model_version", MODEL_VERSION)
      .eq("gw", upcomingGw)
      .in("player_id", capPicks.map((p) => p.fpl_id));
    for (const row of data ?? []) if (row.range) capRange.set(row.player_id as number, row.range as OutcomeRange);
  }

  // Scorecard: completed gameweeks (capped variant), newest first.
  const history = preds
    .filter((p) => p.scored && p.variant === "capped" && p.actual_pts != null && p.predicted_pts != null && p.gw >= CALIB_FROM_GW)
    .sort((a, b) => b.gw - a.gw);

  const calibByPos = new Map(calib.map((c) => [c.position, c]));
  const migrationMissing = predsRes.error != null;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title={<>Best XI{upcomingGw != null ? ` — GW${upcomingGw}` : ""}</>}>
        <ul>
          <li>• The highest-projected squad for the upcoming gameweek, with a £100m budget or none</li>
          <li>• Each week&apos;s pick is scored against what happened; accuracy calibrates future projections</li>
        </ul>
        <ul className="text-xs">
          <li>
            • Best team for <span className="text-foreground">this gameweek only</span>
          </li>
          <li>
            • For transfers, captaincy and chips over several weeks, use the{" "}
            <span className="text-foreground">Optimizer</span>
          </li>
        </ul>
      </PageHeader>

      {migrationMissing && (
        <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-600 dark:text-amber-500">
          The predictions tables aren&apos;t set up yet — run <code>supabase/migrations/0003_predictions.sql</code> in
          Supabase, then the pipeline populates this page.
        </div>
      )}

      <div className="mt-6">
        <BestSquadTabs
          capped={capped}
          uncapped={uncapped}
          opponents={opponents}
          statuses={statuses}
          freeHit={freeHit}
          freeHitNote={freeHit && capped ? freeHitVsBest(freeHit, capped.squad) : null}
        />
      </div>

      {capPicks.length > 0 && capRange.size > 0 && (
        <section className="mt-8 rounded-2xl border border-border bg-card p-4">
          <h2 className="font-display text-lg">Captain call · GW{upcomingGw}</h2>
          {myCap ? (
            <p className="mt-1 text-sm text-muted-foreground">
              This is the best possible £100m team, not yours. Your plan captains <b className="text-foreground">{myCap}</b>, the best pick from your squad.
            </p>
          ) : null}
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {capPicks.map((p) => {
              const r = capRange.get(p.fpl_id);
              return (
                <div key={p.fpl_id} className={`rounded-xl border p-3 ${p.is_captain ? "border-brand/50 bg-brand-soft" : "border-border"}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">
                      <PlayerLink id={p.fpl_id} name={p.web_name} /> <span className="text-xs font-normal text-muted-foreground">{p.team_short}</span>
                    </span>
                    {p.is_captain && <span className="rounded bg-brand px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">C</span>}
                  </div>
                  <div className="mt-1 font-mono text-2xl">{p.xpn.toFixed(1)}</div>
                  {r ? (
                    <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                      <div>Likely range <span className="font-mono text-foreground">{Math.round(r.p10)}–{Math.round(r.p90)}</span></div>
                      <div>10+ pts <span className="font-mono text-foreground">{Math.round(r.p_haul * 100)}%</span> (20+ as captain)</div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
          <Notes label="How to read this">
            Captain goes on the highest average. Likely range = 8–9 weeks in 10 land inside it (2,000 simulated games,
            tested on 89,550 past player-gameweeks); points before the captain doubles them.
          </Notes>
        </section>
      )}

      {chip ? (
        <section className="mt-4 rounded-2xl border border-border bg-card p-4">
          <h2 className="font-display text-lg">{chip.status === "now" ? `Your chip · GW${chip.gw}` : `No chip in GW${upcomingGw ?? ""}`}</h2>
          <p className="mt-1 text-sm">{chip.status === "now" ? "" : "Next up: "}<b>{chip.chip}</b> <span className="text-muted-foreground">· {briefStatus(chip)}</span></p>
          <ChipBriefLines b={chip} className="mt-1" />
        </section>
      ) : null}

      {/* Prediction accuracy */}
      <div className="mt-10 grid gap-8 lg:grid-cols-2">
        <section>
          <div className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Prediction accuracy
          </div>
          {history.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border/60 bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2 text-left">GW</th>
                    <th className="px-3 py-2 text-right">Predicted</th>
                    <th className="px-3 py-2 text-right">Actual</th>
                    <th className="px-3 py-2 text-right">Diff</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h) => {
                    const diff = (h.actual_pts as number) - (h.predicted_pts as number);
                    return (
                      <tr key={h.gw} className="border-b border-border/40">
                        <td className="px-3 py-2 font-medium">GW{h.gw}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{h.predicted_pts!.toFixed(1)}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold">{h.actual_pts!.toFixed(0)}</td>
                        <td
                          className={`px-3 py-2 text-right tabular-nums ${
                            diff >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {diff >= 0 ? "+" : ""}
                          {diff.toFixed(1)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-2xl border border-border bg-card px-4 py-6 text-sm text-muted-foreground">
              No completed gameweeks yet — the predicted vs. actual scorecard appears here after GW1.
            </p>
          )}
          {history.length > 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">From GW{CALIB_FROM_GW}: GW1 was logged before a minutes fix and GW2–5 weren&apos;t logged.</p>
          ) : null}
        </section>

        <section>
          <div className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Model calibration
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            {calib.length > 0 ? (
              <ul className="space-y-2 text-sm">
                {POS_ORDER.map((pos) => {
                  const c = calibByPos.get(pos);
                  const m = c?.multiplier ?? 1;
                  return (
                    <li key={pos} className="flex items-center justify-between">
                      <span className="font-medium">{pos}</span>
                      <span className="tabular-nums text-muted-foreground">
                        ×
                        <span className={m > 1 ? "text-emerald-400" : m < 1 ? "text-amber-400" : "text-foreground"}>
                          {m.toFixed(3)}
                        </span>
                        {c ? <span className="ml-2 text-xs">({c.n_gws} GW{c.n_gws === 1 ? "" : "s"})</span> : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <ul className="space-y-0.5 text-sm text-muted-foreground">
                <li>• Projections run uncalibrated (×1.000) for now</li>
                <li>• Once gameweeks are scored, a position the model over- or under-rates gets a correction here</li>
              </ul>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
