import { Notes } from "@/components/notes";
import Link from "next/link";
import type { Metadata } from "next";
import { LabGate, LabHeader, loadLab } from "@/components/lab-shell";
import { describeDecisions, type Decisions } from "@/lib/model-lab";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Side by side · Model Lab" };

type Move = { gw: number; out: string[]; in: string[]; hits: number; chip: string | null };
type Plan = { planned_pts: number; captain: string | null; moves: Move[]; chips: { chip: string; gw: number }[] };
type Compare = { model: string; pt: Plan; mine: Plan; value: { pt_on_pt: number; mine_on_pt: number; pt_on_mine: number; mine_on_mine: number } };

// Lab › Side by side (Pro): your plan (your model + decisions) next to the plan Point Taken would make for the
// same squad (our model, usual settings). Both are made on every re-plan (worker optimize.run_plan, transfers.compare).
export default async function LabPlansPage() {
  const { user, access } = await loadLab();
  const lines = ["Your plan next to the one Point Taken would make for the same squad", "Week by week: transfers, hits, captain and chips", "Each plan scored on both models, so you can see where they disagree"];
  if (!user || !access) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <LabHeader title="Side by side" lines={lines} step={3} />
        <LabGate signedIn={!!user} title="compare plans" />
      </main>
    );
  }
  const active = user.models.find((m) => m.active);
  const { data: runs } = await user.sb.from("optimizer_runs").select("transfers, horizon, created_at").eq("user_id", user.uid)
    .order("created_at", { ascending: false }).limit(1);
  const t = (runs?.[0]?.transfers ?? {}) as { compare?: Compare | null; model?: string | null };
  const cmp = t.compare && t.model === active?.name ? t.compare : null;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <LabHeader title="Side by side" lines={lines} step={3} models={user.models} />
      {!active ? (
        <Empty>
          Your plans use Point Taken&apos;s model, so there&apos;s nothing to compare yet. Build a model on{" "}
          <Link href="/lab" className="text-brand hover:underline">My model</Link> or set{" "}
          <Link href="/lab/decisions" className="text-brand hover:underline">Decisions</Link>, then press <b>Plan with this model</b>.
        </Empty>
      ) : !cmp ? (
        <Empty>Your plan with <b>{active.name}</b> is being made. It takes 2–3 minutes; refresh this page in a moment.</Empty>
      ) : (
        <Body cmp={cmp} decisions={active.decisions} horizon={(runs?.[0]?.horizon as number) ?? cmp.mine.moves.length} />
      )}
    </main>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="mt-4 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">{children}</p>;
}

function Body({ cmp, decisions, horizon }: { cmp: Compare; decisions: Decisions; horizon: number }) {
  const v = cmp.value;
  const rules = describeDecisions(decisions);
  const gws = [...new Set([...cmp.mine.moves, ...cmp.pt.moves].map((m) => m.gw))].sort((a, b) => a - b);
  const byGw = (p: Plan, g: number) => p.moves.find((m) => m.gw === g);
  const chipAt = (p: Plan, g: number) => p.chips.find((c) => c.gw === g)?.chip;
  const cell = (n: number, best: boolean) => <td className={`px-3 py-2 text-right tabular-nums ${best ? "font-semibold text-emerald-300" : ""}`}>{n.toFixed(1)}</td>;
  return (
    <div className="mt-4 space-y-4">
      <section className="rounded-xl border border-border bg-card p-4">
        <p className="font-medium">Expected points over the next {horizon} weeks</p>
        <Notes label="How this is measured" className="">Each plan&apos;s squads valued on each model&apos;s projections: best XI and captain every week, minus hits. Chips not included.</Notes>
        <table className="mt-3 w-full text-sm">
          <thead className="text-[11px] uppercase text-muted-foreground">
            <tr><th className="text-left" /><th className="px-3 text-right">If your model is right</th><th className="px-3 text-right">If ours is right</th></tr>
          </thead>
          <tbody>
            <tr className="border-t border-border/50"><td className="py-2">Your plan <span className="text-xs text-muted-foreground">({cmp.model})</span></td>{cell(v.mine_on_mine, v.mine_on_mine >= v.pt_on_mine)}{cell(v.mine_on_pt, v.mine_on_pt >= v.pt_on_pt)}</tr>
            <tr className="border-t border-border/50"><td className="py-2">Point Taken&apos;s plan</td>{cell(v.pt_on_mine, v.pt_on_mine > v.mine_on_mine)}{cell(v.pt_on_pt, v.pt_on_pt > v.mine_on_pt)}</tr>
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted-foreground">
          {v.mine_on_pt >= v.pt_on_pt
            ? "Your plan does at least as well even on our numbers."
            : `On our numbers your plan gives up ${(v.pt_on_pt - v.mine_on_pt).toFixed(1)} pts; it pays off only if your model is the better one. Track record on My model and a replay show which is.`}
        </p>
        {rules.length ? <p className="mt-2 text-xs text-muted-foreground">Your decisions: {rules.join(" · ")}</p> : null}
      </section>

      <div className="grid grid-cols-2 gap-3">
        <Tile title="Your captain" value={cmp.mine.captain ?? "–"} sub={`Ours: ${cmp.pt.captain ?? "–"}`} />
        <Tile title="Your chips" value={cmp.mine.chips.map((c) => `${c.chip} GW${c.gw}`).join(", ") || "None planned"} sub={`Ours: ${cmp.pt.chips.map((c) => `${c.chip} GW${c.gw}`).join(", ") || "none planned"}`} />
      </div>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="text-[11px] uppercase text-muted-foreground">
            <tr><th className="px-3 py-2 text-left">GW</th><th className="text-left">Your plan</th><th className="text-left">Point Taken&apos;s plan</th></tr>
          </thead>
          <tbody>
            {gws.map((g) => {
              const a = byGw(cmp.mine, g), b = byGw(cmp.pt, g);
              const same = JSON.stringify([a?.out, a?.in]) === JSON.stringify([b?.out, b?.in]);
              return (
                <tr key={g} className="border-t border-border/50 align-top">
                  <td className="px-3 py-2 text-muted-foreground">GW{g}</td>
                  <td className={`py-2 pr-3 ${same ? "" : "text-[#e9d5ff]"}`}><MoveText m={a} chip={chipAt(cmp.mine, g)} /></td>
                  <td className="py-2 pr-3"><MoveText m={b} chip={chipAt(cmp.pt, g)} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="px-3 pb-2 text-[11px] text-muted-foreground">Weeks where your plan differs are highlighted.</p>
      </section>
    </div>
  );
}

function MoveText({ m, chip }: { m?: Move; chip?: string }) {
  const parts: string[] = [];
  if (chip) parts.push(chip);
  if (m && m.out.length) parts.push(m.out.map((o, i) => `${o} → ${m.in[i] ?? "?"}`).join(", ") + (m.hits ? ` (−${4 * m.hits})` : ""));
  return <>{parts.length ? parts.join(" · ") : <span className="text-muted-foreground">Roll</span>}</>;
}

function Tile({ title, value, sub }: { title: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2.5">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{title}</p>
      <p className="font-display text-lg leading-tight">{value}</p>
      <p className="text-[11px] text-muted-foreground">{sub}</p>
    </div>
  );
}
