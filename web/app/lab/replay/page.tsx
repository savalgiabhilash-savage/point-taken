import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import type { Metadata } from "next";
import { Loader2 } from "lucide-react";
import { LabGate, LabHeader, NeedsMigration, loadLab } from "@/components/lab-shell";
import { ReplayButtons, RefreshWhileRunning } from "@/components/lab-replay";
import { describeDecisions, type Decisions } from "@/lib/model-lab";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Replay · Model Lab" };

type Side = { points: number; hits: number; transfers: number; chips: { gw: number; chip: string; pts: number }[]; by_gw: { gw: number; pts: number }[] };
type Result = Side & { big: number; poor: number; baseline: Side; error?: string };
type Replay = { id: string; name: string; decisions: Decisions; season: string; horizon: number; status: string; result: Result | null; created_at: string; started_at: string | null };

// Lab › Replay (Pro): your planning decisions replayed on last season (worker lab_replay.py via GitHub Actions),
// scored on actual points, next to the usual settings on the same projections.
export default async function LabReplayPage() {
  const { user, access } = await loadLab();
  const lines = ["Your planning decisions played out over last season (2025/26), week by week, scored on real points", "Uses Point Taken's projections as they were at each deadline: it tests your decisions, not your projection dials", "Compared with the usual settings on the same season. Takes 15–30 minutes; 3 a day"];
  if (!user || !access) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <LabHeader title="Replay" lines={lines} step={4} />
        <LabGate signedIn={!!user} title="test your decisions" />
      </main>
    );
  }
  const { data, error } = await user.sb.from("lab_replays").select("id, name, decisions, season, horizon, status, result, created_at, started_at")
    .eq("user_id", user.uid).order("created_at", { ascending: false }).limit(8);
  const replays = (data ?? []) as Replay[];
  const running = replays.some((r) => r.status === "queued" || r.status === "running");
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <LabHeader title="Replay" lines={lines} step={4} models={user.models} />
      {error ? <NeedsMigration /> : null}
      <RefreshWhileRunning running={running} />
      <section className="mt-4 rounded-xl border border-border bg-card p-4">
        <p className="font-medium">Run a replay</p>
        {user.models.length ? (
          <>
            <p className="mb-3 text-xs text-muted-foreground">Pick a saved model to replay its decisions, or set new ones on <Link href="/lab/decisions" className="text-brand hover:underline">Decisions</Link> and press Test on last season.</p>
            <ReplayButtons models={user.models} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Set your decisions on <Link href="/lab/decisions" className="text-brand hover:underline">Decisions</Link>, then press <b>Test on last season</b>.</p>
        )}
      </section>
      <div className="mt-4 space-y-3">
        {replays.map((r) => <ReplayCard key={r.id} r={r} />)}
      </div>
    </main>
  );
}

function ReplayCard({ r }: { r: Replay }) {
  const rules = describeDecisions(r.decisions);
  const head = (
    <div className="flex flex-wrap items-baseline gap-2">
      <p className="font-medium">{r.name}</p>
      <p className="text-xs text-muted-foreground">{r.season.replace("-", "/")} · {r.horizon} weeks ahead · <LocalTime at={r.created_at} show="date" /></p>
    </div>
  );
  const sub = <p className="mt-0.5 text-xs text-muted-foreground">{rules.length ? rules.join(" · ") : "Point Taken's usual settings"}</p>;
  if (r.status !== "done" || !r.result || r.result.error) {
    return (
      <section className="rounded-xl border border-border bg-card p-4">
        {head}{sub}
        {r.status === "failed" ? <p className="mt-2 text-sm text-rose-300">This replay failed. Try again; if it keeps failing, tell us.</p> : (
          <p className="mt-2 inline-flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{r.status === "queued" ? "Starting…" : "Playing the season week by week…"} usually 15–30 minutes. This page updates itself.</p>
        )}
      </section>
    );
  }
  const res = r.result, base = res.baseline;
  const diff = res.points - base.points;
  // Cumulative points difference by gameweek, for the little chart.
  const bmap = new Map(base.by_gw.map((x) => [x.gw, x.pts]));
  const cum = res.by_gw.reduce<{ gw: number; d: number }[]>((acc, x) => [...acc, { gw: x.gw, d: (acc.at(-1)?.d ?? 0) + x.pts - (bmap.get(x.gw) ?? 0) }], []);
  const max = Math.max(1, ...cum.map((c) => Math.abs(c.d)));
  const W = 600, H = 80;
  const pts = cum.map((c, i) => `${(i / Math.max(1, cum.length - 1)) * W},${H / 2 - (c.d / max) * (H / 2 - 4)}`).join(" ");
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      {head}{sub}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Your decisions" value={`${res.points}`} sub="points over the season" />
        <Stat label="Usual settings" value={`${base.points}`} sub="same season, same projections" />
        <Stat label="Difference" value={`${diff > 0 ? "+" : ""}${diff}`} sub={diff > 0 ? "you'd have scored more" : diff < 0 ? "you'd have scored less" : "the same"} tone={diff > 0 ? "text-emerald-300" : diff < 0 ? "text-rose-300" : ""} />
        <Stat label="Transfers / hits" value={`${res.transfers} / ${res.hits}`} sub={`usual: ${base.transfers} / ${base.hits}`} />
      </div>
      <figure className="mt-3">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-20 w-full" preserveAspectRatio="none" role="img" aria-label="Running points difference by gameweek">
          <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="currentColor" className="text-border" strokeDasharray="4 4" />
          <polyline points={pts} fill="none" stroke={diff >= 0 ? "#6ee7b7" : "#fda4af"} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        <figcaption className="flex justify-between text-[11px] text-muted-foreground"><span>GW{cum[0]?.gw}</span><span>Running difference vs usual settings</span><span>GW{cum.at(-1)?.gw}</span></figcaption>
      </figure>
      <p className="mt-2 text-xs text-muted-foreground">
        Chips played: {res.chips.map((c) => `${c.chip} GW${c.gw} (${c.pts})`).join(", ") || "none"} · usual: {base.chips.map((c) => `${c.chip} GW${c.gw}`).join(", ") || "none"}.
        {" "}One season is one sample: a difference under ~30 points can be luck.
      </p>
    </section>
  );
}

function Stat({ label, value, sub, tone = "" }: { label: string; value: string; sub: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-border/70 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`font-display text-xl ${tone}`}>{value}</p>
      <p className="text-[11px] text-muted-foreground">{sub}</p>
    </div>
  );
}
