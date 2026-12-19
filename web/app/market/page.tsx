import { Notes } from "@/components/notes";
import Link from "next/link";
import { ArrowDown, ArrowUp, TrendingDown, TrendingUp } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { pageMeta } from "@/lib/seo";
import { mySquadIds } from "@/lib/my-squad";
import { playerHref } from "@/lib/player-slug";
import { fplBootstrap, type FplElement } from "@/lib/fpl-public";

export const metadata = pageMeta(
  "/market",
  "FPL Price Changes & Most Transferred Players This Gameweek",
  "FPL price rises and falls this gameweek, the most transferred in and out players, and which players are under the most price pressure, from the official FPL data.",
);
export const revalidate = 1800;

// The transfer market, from FPL's own bootstrap-static (cached 30 min): FPL's official price predictor
// (price_change_percent: progress toward the next change, ±100% = it changes; price_change_projections: tonight
// and the next two nights), this gameweek's price changes, and the most transferred in and out.
const POS = ["", "GK", "DEF", "MID", "FWD"];
const N = 10;

type Ctx = { team: Map<number, string>; mine: Set<number> };
function Row({ e, right, tone, ctx }: { e: FplElement; right: React.ReactNode; tone?: "up" | "down"; ctx: Ctx }) {
  const own = ctx.mine.has(e.id);
  return (
    <li>
      <Link href={playerHref(e.id, e.web_name)} className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent ${own ? "bg-brand/10" : ""}`}>
        <span className="w-8 text-[10px] font-semibold text-muted-foreground">{POS[e.element_type]}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate"><b>{e.web_name}</b>{own ? <span className="ml-1 text-[10px] font-semibold text-brand">YOURS</span> : null}</span>
          <span className="block truncate text-xs text-muted-foreground">{ctx.team.get(e.team)} · £{(e.now_cost / 10).toFixed(1)}m · {e.selected_by_percent}% own</span>
        </span>
        <span className={`shrink-0 tabular-nums ${tone === "up" ? "text-emerald-300" : tone === "down" ? "text-rose-300" : ""}`}>{right}</span>
      </Link>
    </li>
  );
}
function Card({ title, sub, icon, children }: { title: string; sub: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="flex items-center gap-2 font-display text-lg">{icon}{title}</h2>
      <p className="text-xs text-muted-foreground">{sub}</p>
      <ul className="mt-2 space-y-0.5">{children}</ul>
    </section>
  );
}

export default async function MarketPage() {
  const [boot, mine] = await Promise.all([fplBootstrap(), mySquadIds()]);
  if (!boot) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <PageHeader title="Prices" />
        <p className="mt-6 text-sm text-muted-foreground">FPL&apos;s data didn&apos;t load. Try again in a minute.</p>
      </main>
    );
  }
  const team = new Map(boot.teams.map((t) => [t.id, t.short_name]));
  const gw = boot.events.find((e) => e.is_next)?.id ?? boot.events.find((e) => e.is_current)?.id;
  const ps = boot.elements.filter((e) => e.status !== "u");
  const net = (e: FplElement) => e.transfers_in_event - e.transfers_out_event;
  const pct = (e: FplElement) => (e.price_change_locked_until || e.price_change_calibrating ? 0 : Number(e.price_change_percent ?? 0));
  // When FPL projects the change: the first night whose projected progress reaches ±100%.
  const when = (e: FplElement) => {
    const hit = (e.price_change_projections ?? []).find((x) => Math.abs(Number(x.projected_percent)) >= 100);
    return hit ? ["tonight", "tomorrow", "in 2 days"][hit.offset] ?? "soon" : null;
  };

  const risen = ps.filter((e) => e.cost_change_event > 0).sort((a, b) => b.cost_change_event - a.cost_change_event || net(b) - net(a));
  const fallen = ps.filter((e) => e.cost_change_event < 0).sort((a, b) => a.cost_change_event - b.cost_change_event || net(a) - net(b));
  const ins = [...ps].sort((a, b) => b.transfers_in_event - a.transfers_in_event).slice(0, N);
  const outs = [...ps].sort((a, b) => b.transfers_out_event - a.transfers_out_event).slice(0, N);
  const up = ps.filter((e) => pct(e) > 0).sort((a, b) => pct(b) - pct(a)).slice(0, N);
  const down = ps.filter((e) => pct(e) < 0).sort((a, b) => pct(a) - pct(b)).slice(0, N);
  const tag = (e: FplElement) => {
    const w = when(e);
    return <>{w ? <span className="mr-1.5 rounded bg-muted px-1 text-[10px] font-semibold uppercase">{w}</span> : null}{Math.round(Math.abs(pct(e)))}%</>;
  };
  const k = (n: number) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}m` : Math.abs(n) >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`);
  const ctx: Ctx = { team, mine };

  const empty = <li className="px-2 py-1.5 text-sm text-muted-foreground">None yet this gameweek.</li>;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Prices">
        <ul>
          <li>• Prices and transfers for GW{gw}, from FPL&apos;s official data (refreshed every 30 minutes)</li>
          <li>• Prices move overnight when enough managers buy or sell. Buy risers early, sell fallers before they drop</li>
        </ul>
      </PageHeader>

      <div className="mt-6 grid gap-4 md:grid-cols-2 [&>*]:min-w-0">
        <Card title="Likely to rise" sub="FPL's price predictor: how close each is to a rise (100% = it rises)" icon={<TrendingUp className="size-5 text-emerald-300" />}>
          {up.length ? up.map((e) => <Row key={e.id} ctx={ctx} e={e} tone="up" right={tag(e)} />) : empty}
        </Card>
        <Card title="Likely to fall" sub="How close each is to a fall (100% = it falls)" icon={<TrendingDown className="size-5 text-rose-300" />}>
          {down.length ? down.map((e) => <Row key={e.id} ctx={ctx} e={e} tone="down" right={tag(e)} />) : empty}
        </Card>
        <Card title="Most transferred in" sub={`This gameweek, ${k(ins.reduce((s, e) => s + e.transfers_in_event, 0))} moves in the top ${N}`} icon={<ArrowUp className="size-5 text-brand" />}>
          {ins.map((e) => <Row key={e.id} ctx={ctx} e={e} right={k(e.transfers_in_event)} />)}
        </Card>
        <Card title="Most transferred out" sub="This gameweek" icon={<ArrowDown className="size-5 text-brand" />}>
          {outs.map((e) => <Row key={e.id} ctx={ctx} e={e} right={k(e.transfers_out_event)} />)}
        </Card>
        <Card title="Price rises" sub="Since the last deadline" icon={<TrendingUp className="size-5 text-emerald-300" />}>
          {risen.length ? risen.slice(0, 15).map((e) => <Row key={e.id} ctx={ctx} e={e} tone="up" right={`+£${(e.cost_change_event / 10).toFixed(1)}m`} />) : empty}
        </Card>
        <Card title="Price falls" sub="Since the last deadline" icon={<TrendingDown className="size-5 text-rose-300" />}>
          {fallen.length ? fallen.slice(0, 15).map((e) => <Row key={e.id} ctx={ctx} e={e} tone="down" right={`−£${(Math.abs(e.cost_change_event) / 10).toFixed(1)}m`} />) : empty}
        </Card>
      </div>
      <Notes label="How to read this">Price, then % of managers who own him. Your players are highlighted. Rise and fall predictions are FPL&apos;s own, updated through the day; a guide, not a guarantee.</Notes>
    </main>
  );
}
