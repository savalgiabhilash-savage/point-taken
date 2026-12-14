import Link from "next/link";
import type { Metadata } from "next";
import { createServerSupabase } from "@/lib/supabase/server";
import { PageHeader } from "@/components/shell";
import { Paywall } from "@/components/paywall";
import { proAccess } from "@/lib/billing";
import { MODEL_VERSION } from "@/lib/supabase";
import { LAB_COLS, toLabRow, unflatten, type Components } from "@/lib/model-lab";
import { ModelLab, type LabPlayer, type SavedModel, type PastGw } from "@/components/model-lab";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Model Lab" };

const PAST_GWS = 6; // gameweeks of track record to score models on

// Model Lab (Pro): build your own expected-points model from the parts of ours, compare it live, score it on actual
// points, and plan your team with it. The formula is lib/model-lab.ts (worker twin: fpl_worker/model_lab.py).
export default async function LabPage() {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  const head = (
    <PageHeader title="Model Lab">
      <ul>
        <li>• Your own projection model: decide what counts (minutes, attack, defence, fixtures, form, odds, crowd, value)</li>
        <li>• 15 ready-made models to start from; compare yours with Point Taken&apos;s on every player</li>
        <li>• Score it on actual points, then plan your transfers, captain and chips with it</li>
      </ul>
    </PageHeader>
  );
  if (!auth.user) {
    return (
      <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
        {head}
        <p className="mt-4 text-sm text-muted-foreground"><Link href="/login" className="text-brand hover:underline">Log in</Link> to build your own model.</p>
      </main>
    );
  }
  if (!(await proAccess(sb)).access) {
    return (
      <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
        {head}
        <Paywall
          title="Build your own model"
          preview={false}
          lines={["29 dials over every part of the projection: minutes, goals, assists, clean sheets, fixtures, odds, form, ownership, value", "15 ready-made models (fixture merchant, form chaser, DefCon grinder…) to start from", "Compare with Point Taken's model, score it on actual points, and plan your team with it"]}
        />
      </main>
    );
  }

  const { data: first } = await sb.from("projections").select("gw").eq("model_version", MODEL_VERSION).order("gw").limit(1);
  const gw = first?.[0]?.gw as number | undefined;
  const [projRes, plRes, teamRes, modelsRes, pastGwRes] = await Promise.all([
    gw ? sb.from("projections").select(LAB_COLS).eq("model_version", MODEL_VERSION).eq("gw", gw).gte("x_pts", 0.2).limit(1000) : Promise.resolve({ data: [] }),
    sb.from("players").select("fpl_id, web_name, position, team_id, now_cost, form, ict_index, status"),
    sb.from("teams").select("fpl_id, short_name"),
    sb.from("user_models").select("id, name, dials, decisions, active, updated_at").eq("user_id", auth.user.id).order("updated_at"),
    sb.from("prediction_log").select("gw").eq("scored", true).not("lab", "is", null).order("gw", { ascending: false }).limit(1),
  ]);
  const players = new Map((plRes.data ?? []).map((p) => [p.fpl_id as number, p]));
  const short = new Map((teamRes.data ?? []).map((t) => [t.fpl_id as number, t.short_name as string]));
  const slim = (c: Components) => (c.range ? { ...c, range: { p10: c.range.p10, p50: c.range.p50, p90: c.range.p90, p_haul: c.range.p_haul } } : c);
  const toPlayer = (r: Record<string, unknown>, gwN: number): LabPlayer | null => {
    const p = players.get(r.player_id as number);
    if (!p || p.status === "u") return null;
    const row = toLabRow({ ...unflatten(r), gw: gwN }, p);
    return { ...row, c: slim(row.c), name: p.web_name as string, team: p.team_id as number, club: short.get(p.team_id as number) ?? "" };
  };
  const rows = ((projRes.data ?? []) as unknown as Record<string, unknown>[]).map((r) => toPlayer(r, gw!)).filter((x): x is LabPlayer => !!x);

  // Track record: past deadlines' stored projection parts (prediction_log.lab, from migration 0031 on) with actual points.
  const past: PastGw[] = [];
  const lastScored = pastGwRes.data?.[0]?.gw as number | undefined;
  if (lastScored) {
    const out: Record<string, unknown>[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await sb.from("prediction_log").select("gw, player_id, actual_pts, lab").eq("scored", true).not("lab", "is", null)
        .gt("gw", lastScored - PAST_GWS).order("gw").order("player_id").range(from, from + 999);
      out.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    const byGw = new Map<number, PastGw["rows"]>();
    for (const r of out) {
      const lab = r.lab as Record<string, unknown>;
      const pl = toPlayer({ ...lab, player_id: r.player_id }, r.gw as number);
      if (!pl) continue;
      if (!byGw.has(r.gw as number)) byGw.set(r.gw as number, []);
      byGw.get(r.gw as number)!.push({ ...pl, actual: Number(r.actual_pts ?? 0) });
    }
    for (const [g, rs] of [...byGw].sort((a, b) => a[0] - b[0])) past.push({ gw: g, rows: rs });
  }

  const models = modelsRes.error ? null : ((modelsRes.data ?? []) as SavedModel[]);
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
      {head}
      {models === null ? (
        <p className="mt-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">Saving models needs database migration 0031. You can still try every dial below.</p>
      ) : null}
      <ModelLab gw={gw ?? null} rows={rows} models={models ?? []} past={past} />
    </main>
  );
}
