import Link from "next/link";
import { createServerSupabase } from "@/lib/supabase/server";
import { ChipStrategy, type ChipEntry } from "@/components/chip-strategy";
import type { Moves } from "@/components/chip-case";
import type { ChipFixtures } from "@/lib/chip-case";
import { opponentLabels } from "@/lib/fixtures";
import { PageHeader } from "@/components/shell";
import { ModelUsed } from "@/components/model-used";
import { Paywall } from "@/components/paywall";
import { proAccess } from "@/lib/billing";

export const dynamic = "force-dynamic";

// Chips tab: for every chip, when it's worth playing and exactly what to change if you play it in any
// gameweek of your plan. The worker computes each option (optimize.py _chip_plan -> transfers.chips).
export default async function ChipsPage({ searchParams }: { searchParams: Promise<{ chip?: string; half?: string; gw?: string }> }) {
  const supabase = await createServerSupabase();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <PageHeader title="Chips" />
        <p className="mt-4 text-sm text-muted-foreground">
          <Link href="/login" className="text-brand hover:underline">Log in</Link> to see chip guidance for your own squad.
        </p>
      </main>
    );
  }

  if (!(await proAccess(supabase)).access) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <PageHeader title="Chips" />
        <Paywall
          title="Know exactly when to play each chip"
          lines={["Wildcard, Free Hit, Bench Boost and Triple Captain planned together with your transfers", "The best week for each, looking ahead to doubles and blanks", "What each chip would change in your squad, for any week of your plan"]}
        />
      </main>
    );
  }

  const { data: runs } = await supabase
    .from("optimizer_runs")
    .select("transfers, chip_reco, horizon, created_at")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(1);
  const run = runs?.[0];
  const t = (run?.transfers ?? {}) as {
    chips?: ChipEntry[]; chips_next?: ChipEntry[]; chip_fixtures?: ChipFixtures | null; chip_without?: Moves | null; model?: string | null;
    path?: { gw: number; in: { web_name: string }[]; out: { web_name: string }[]; hits: number }[];
  };
  const next = t.chips_next ?? [];
  const path = (t.path ?? []).map((s) => ({ gw: s.gw, hits: s.hits, in: s.in.map((p) => p.web_name), out: s.out.map((p) => p.web_name) }));
  const chips = (t.chips ?? []).filter((c) => Array.isArray(c.options));
  // Each chip option's GW, so its squad cards show the opponents of that week.
  const opponentsByGw = await opponentLabels(supabase, [...chips, ...next].flatMap((c) => c.options.map((o) => o.gw)));

  const { data: ownRows } = await supabase.from("players").select("fpl_id, selected_by_percent");
  const ownership: Record<number, number> = Object.fromEntries(
    (ownRows ?? []).map((r) => [r.fpl_id as number, Number(r.selected_by_percent ?? 0)]),
  );

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Chips" right={<ModelUsed name={t.model} />}>
        <ul>
        <li>• The case for each chip: the fixtures it targets, where the gain comes from, every week compared, and the risks</li>
        <li>• Gains are extra projected points compared with playing that week normally</li>
        <li>• Chips are planned together with your transfers, looking ahead to the end of each half; several can be planned, each in its own week</li>
        <li>• Each chip box gives the verdict, then the best week behind it. &quot;Save it for GW28&quot; = the best week before it expires. &quot;Keep for later&quot; = the best week so far isn&apos;t worth it yet. &quot;No week worth it&quot; = nothing beats playing normally by at least 1 point</li>
        <li>• The GW20–38 set is checked in every week to GW38. Weeks past your plan assume you keep making your normal transfers. Chips expire after GW19 and GW38</li>
        <li>• The same verdict and reasons show on Transfers, This week, Best XI and in Ask AI</li>
        <li>• Tap the i on any player for why he&apos;s in the chip squad</li>
      </ul>
      </PageHeader>

      {run?.chip_reco ? (
        <div className="mt-5 rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-3">
          <span className="text-xs font-medium uppercase tracking-wide text-violet-300">Recommendation</span>
          <ul className="mt-1 space-y-0.5 text-sm">
            {run.chip_reco
              .split(/(?<=\.)\s+|\s+—\s+|;\s+/)
              .filter((x: string) => x.trim())
              .map((x: string, i: number) => (
                <li key={i}>• {x.replace(/\.$/, "")}</li>
              ))}
          </ul>
        </div>
      ) : null}

      {chips.length ? (
        <ChipStrategy chips={chips} next={next} ownership={ownership} opponentsByGw={opponentsByGw} fixtures={t.chip_fixtures ?? null} without={t.chip_without ?? null} path={path} start={await searchParams} />
      ) : (
        <ul className="mt-6 space-y-0.5 text-sm text-muted-foreground">
          <li>• No chip guidance yet for your squad</li>
          <li>
            • Open the <Link href="/optimizer" className="text-brand hover:underline">Optimizer</Link> and run
            &quot;Optimize my squad&quot;; chip options appear here a minute or two later
          </li>
        </ul>
      )}
    </main>
  );
}
