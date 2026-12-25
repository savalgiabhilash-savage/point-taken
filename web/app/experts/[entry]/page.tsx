import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell";
import { createServerSupabase } from "@/lib/supabase/server";
import { proAccess } from "@/lib/billing";
import { loadCtx, loadManager, loadTips, type GapPlayer } from "@/lib/follow";
import { INFLUENCERS } from "@/lib/influencers";
import { fpl } from "@/lib/rivals";
import { opponentLabels } from "@/lib/fixtures";
import { SquadPitch, type SquadPlayer } from "@/components/squad-pitch";
import { FollowButton, GapCheck } from "@/components/follow";
import { TipItem } from "@/components/experts-views";
import { playerHref } from "@/lib/player-slug";
import type { Position } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const metadata = { title: "Expert's team", robots: { index: false } };

// One manager's page (any FPL team ID; the curated experts get their channel and tips): their latest squad on a pitch
// with our projections for the next GW, what they're saying for the coming weeks (picks from their videos, worker
// experts.py --tips), the moves they made for their latest GW, their record, and the gap check against your team.

type Props = { params: Promise<{ entry: string }> };
type History = { past: { season_name: string; total_points: number; rank: number | null }[]; chips: { name: string; event: number }[] };
type Transfer = { element_in: number; element_out: number; event: number };
const CHIP: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
const rankText = (r: number | null) => (r ? `#${r.toLocaleString("en-GB")}` : "–");

export default async function ExpertPage({ params }: Props) {
  const entry = Number((await params).entry);
  if (!Number.isInteger(entry) || entry <= 0) notFound();
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  const inf = INFLUENCERS.find((x) => x.entry === entry) ?? null;
  const wrap = (title: string, body: React.ReactNode) => (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title={title}>
        <ul>
          <li>• Their squad at the last deadline, with our projected points for the next gameweek (FPL hides their next team until the deadline)</li>
          <li>• What they&apos;re saying for the coming weeks: picks read from their latest videos, with links</li>
          <li>• The moves they made, their record, and how their squad differs from yours</li>
        </ul>
      </PageHeader>
      <p className="mt-3 text-xs"><Link href="/experts" className="text-brand hover:underline">← All experts</Link></p>
      {body}
    </main>
  );
  if (!auth.user) return wrap(inf?.name ?? `Team ${entry}`, <p className="mt-4 text-sm text-muted-foreground"><Link href="/login" className="text-brand hover:underline">Log in</Link> to see this team.</p>);

  const ctx = await loadCtx(sb, auth.user.id);
  const [{ access }, m, hist, transfers, tips, { data: fol }] = await Promise.all([
    proAccess(sb),
    loadManager(ctx, entry),
    fpl<History>(`entry/${entry}/history/`, 1800).catch(() => null),
    fpl<Transfer[]>(`entry/${entry}/transfers/`, 1800).catch(() => [] as Transfer[]),
    loadTips(sb, { entry, limit: 8 }),
    sb.from("follows").select("entry_id").eq("user_id", auth.user.id).eq("entry_id", entry).maybeSingle(),
  ]);
  const title = inf?.name ?? (m.manager || `Team ${entry}`);
  if (m.error && !m.squad.length) return wrap(title, <p className="mt-4 text-sm text-muted-foreground">{m.error}</p>);

  const nextGw = ctx.nextGw;
  const opponents = nextGw != null ? ((await opponentLabels(sb, [nextGw]))[nextGw] ?? {}) : undefined;
  const toSP = (p: GapPlayer): SquadPlayer => {
    const c = ctx.by.get(p.id);
    return {
      fpl_id: p.id, web_name: p.name, position: p.pos as Position, team_short: p.team, now_cost: Math.round(p.price * 10),
      status: c?.status ?? "a", is_captain: p.id === m.captainId, is_vice_captain: p.id === m.vice,
      xp_next: c?.xp1 ?? 0, xp_horizon: p.xp5, ownership: c?.own ?? null,
    };
  };
  const bench = new Set(m.bench);
  const xi = m.squad.filter((p) => !bench.has(p.id));
  const byPos = (pos: string) => xi.filter((p) => p.pos === pos).map(toSP);
  const benchSP = m.bench.map((id) => m.squad.find((p) => p.id === id)).filter((p): p is GapPlayer => !!p).map(toSP);
  const moves = transfers.filter((t) => t.event === m.gw);
  const name = (id: number) => ctx.toGap([id])[0];
  const chipsUsed = (hist?.chips ?? []).map((c) => `${CHIP[c.name] ?? c.name} GW${c.event}`);
  const past = (hist?.past ?? []).filter((p) => p.rank).slice(-5).reverse();

  return wrap(title,
    <div className="mt-4 space-y-4">
      <section className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-border bg-card p-4">
        <div className="min-w-0">
          <h2 className="truncate font-display text-lg">{m.manager}{inf ? <span className="text-sm text-muted-foreground"> · {m.team}</span> : null}</h2>
          <p className="text-xs text-muted-foreground">
            {inf?.url ? <><a href={inf.url} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">{inf.channel}</a> · </> : null}
            <a href={`https://fantasy.premierleague.com/entry/${entry}/history`} target="_blank" rel="noopener noreferrer" className="hover:text-brand">FPL team {entry}</a>
          </p>
        </div>
        <FollowButton entry={entry} following={!!fol} name={title} />
        <dl className="grid w-full grid-cols-3 gap-2 text-center sm:grid-cols-4">
          <div className="rounded-lg bg-muted/40 p-2"><dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Overall rank</dt><dd className="font-mono text-sm tabular-nums">{rankText(m.rank)}</dd></div>
          <div className="rounded-lg bg-muted/40 p-2"><dt className="text-[10px] uppercase tracking-wide text-muted-foreground">GW{m.gw} points</dt><dd className="font-mono text-sm tabular-nums">{m.gwPoints ?? "–"}</dd></div>
          <div className="rounded-lg bg-muted/40 p-2"><dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Total</dt><dd className="font-mono text-sm tabular-nums">{m.total ?? "–"}</dd></div>
          <div className="col-span-3 rounded-lg bg-muted/40 p-2 sm:col-span-1"><dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Chips used</dt><dd className="text-xs">{chipsUsed.join(", ") || "None"}</dd></div>
        </dl>
      </section>

      <section>
        <h2 className="font-display text-lg">Their latest squad</h2>
        <p className="mb-2 text-xs text-muted-foreground">As at the GW{m.gw} deadline{m.chip === "FH" ? " (the team they go back to after their Free Hit)" : ""}; points are our projections for GW{nextGw} if they keep it.</p>
        <SquadPitch gk={byPos("GK")} def={byPos("DEF")} mid={byPos("MID")} fwd={byPos("FWD")} bench={benchSP} opponents={opponents} gw={nextGw} />
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-display text-lg">What they&apos;re saying for the coming weeks</h2>
        {!inf?.youtube ? (
          <p className="mt-1 text-sm text-muted-foreground">{inf?.url ? <>Their advice is mostly on <a href={inf.url} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">{inf.channel}</a>, which we can&apos;t read.</> : "We don't follow this manager's videos."} Their actual moves are below.</p>
        ) : !access ? (
          <p className="mt-1 text-sm text-muted-foreground">The picks from their latest videos are part of <Link href="/pricing" className="text-brand hover:underline">Pro</Link>.</p>
        ) : tips.length ? (
          <ul className="mt-1">{tips.map((t) => <TipItem key={t.url} t={t} />)}</ul>
        ) : <p className="mt-1 text-sm text-muted-foreground">No videos in the last 10 days yet. New ones are read twice a day.</p>}
        {inf?.youtube && access ? <p className="mt-2 text-[11px] text-muted-foreground">Read by Claude Haiku from each video&apos;s title and description, not the video itself. &quot;Considering&quot; = named as an option, not a decision.</p> : null}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-4">
          <h2 className="font-display text-lg">Their moves for GW{m.gw}</h2>
          {moves.length ? (
            <ul className="mt-2 space-y-1 text-sm">
              {moves.map((t, i) => {
                const o = name(t.element_out), n = name(t.element_in);
                return <li key={i}>{o ? <Link href={playerHref(o.id, o.name)} className="text-muted-foreground hover:text-brand">{o.name}</Link> : "?"} <span className="text-muted-foreground">→</span> {n ? <Link href={playerHref(n.id, n.name)} className="font-medium hover:text-brand">{n.name}</Link> : "?"}</li>;
              })}
            </ul>
          ) : <p className="mt-1 text-sm text-muted-foreground">No transfers{m.chip ? ` (played ${m.chip})` : ""}.</p>}
          <p className="mt-2 text-[11px] text-muted-foreground">Captain: {m.captain ?? "–"}. Moves for GW{nextGw} show after its deadline.</p>
        </section>
        <section className="rounded-2xl border border-border bg-card p-4">
          <h2 className="font-display text-lg">Record</h2>
          {past.length ? (
            <ul className="mt-2 space-y-1 text-sm">
              {past.map((p) => <li key={p.season_name} className="flex justify-between gap-2"><span>{p.season_name}</span><span className="font-mono tabular-nums">{rankText(p.rank)} <span className="text-xs text-muted-foreground">({p.total_points} pts)</span></span></li>)}
            </ul>
          ) : <p className="mt-1 text-sm text-muted-foreground">No past seasons on FPL.</p>}
        </section>
      </div>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-display text-lg">Their squad vs yours</h2>
        {ctx.mine.length !== 15 ? <p className="mt-1 text-sm text-muted-foreground">Connect your FPL team in <Link href="/settings#team" className="text-brand hover:underline">Settings</Link> to compare.</p>
          : access ? <div className="mt-1"><GapCheck moves={m.moves} allGain={m.allGain} ft={ctx.ft} bank={ctx.bank} nextGw={nextGw} userId={auth.user.id} manager={title} mine={ctx.mine} /></div>
          : <p className="mt-1 text-sm text-muted-foreground">You share {m.shared} of 15. <Link href="/pricing" className="text-brand hover:underline">Pro</Link> shows what each difference is worth to our model and plans the moves you pick.</p>}
      </section>
    </div>,
  );
}
