import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { createServerSupabase } from "@/lib/supabase/server";
import { proAccess } from "@/lib/billing";
import { FREE_FOLLOWS, MAX_FOLLOWS, expertsCrowd, loadCtx, loadFollowed, loadInfluencers, loadScoreboard, loadTips, loadTopCrowd, topManagers, type Followed, type GapPlayer, type InfluencerRow, type TopManager } from "@/lib/follow";
import { CrowdView, Scoreboard, TipConsensus, TipsFeed } from "@/components/experts-views";
import { INFLUENCERS } from "@/lib/influencers";
import { AddTeam, FollowButton, GapCheck, InfluencerTable } from "@/components/follow";
import { Notes } from "@/components/notes";
import { playerHref } from "@/lib/player-slug";

export const dynamic = "force-dynamic";
export const metadata = { title: "Follow the experts", robots: { index: false } };

// Follow the experts (lib/follow.ts), four tabs (?tab=): Experts (the 20 creators, the app's priority, their tips),
// Top 1,000 (what the overall top 1,000 or the 20 experts own, captain, buy and sell, with our verdict), Following
// (any manager you follow, with the gap check) and Scoreboard (actual points: you, experts, top 1,000, our Best XI).
// A creator's or manager's own page: /experts/[entry].

const TABS = [["experts", "Experts"], ["top", "Top 1,000"], ["following", "Following"], ["scoreboard", "Scoreboard"]] as const;
type Tab = (typeof TABS)[number][0];

const rankText = (r: number | null) => (r ? `#${r.toLocaleString("en-GB")}` : "–");

function Card({ f, mine, squad, pro, ft, bank, nextGw, userId }: { f: Followed; mine: Set<number>; squad: GapPlayer[]; pro: boolean; ft: number; bank: number; nextGw: number | null; userId: string }) {
  const byPos = ["GK", "DEF", "MID", "FWD"].map((pos) => [pos, f.squad.filter((p) => p.pos === pos)] as const);
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-display text-lg"><Link href={`/experts/${f.entry}`} className="hover:text-brand">{f.manager || `Team ${f.entry}`}</Link></h2>
          <p className="truncate text-xs text-muted-foreground">{f.team} · team {f.entry}</p>
        </div>
        <FollowButton entry={f.entry} following name={f.manager || `team ${f.entry}`} />
      </div>
      {f.error ? <p className="mt-3 text-sm text-muted-foreground">{f.error}</p> : (
        <>
          <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-muted/40 p-2"><dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Overall rank</dt><dd className="font-mono text-sm tabular-nums">{rankText(f.rank)}</dd></div>
            <div className="rounded-lg bg-muted/40 p-2"><dt className="text-[10px] uppercase tracking-wide text-muted-foreground">GW{f.gw} points</dt><dd className="font-mono text-sm tabular-nums">{f.gwPoints ?? "–"}</dd></div>
            <div className="rounded-lg bg-muted/40 p-2"><dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Captain</dt><dd className="truncate text-sm">{f.captain ?? "–"}{f.chip ? <span className="text-xs text-muted-foreground"> · {f.chip}</span> : null}</dd></div>
          </dl>
          <div className="mt-3 space-y-1 text-sm">
            {byPos.map(([pos, list]) => (
              <p key={pos} className="leading-relaxed">
                <span className="mr-1.5 inline-block w-9 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{pos}</span>
                {list.map((p, i) => (
                  <span key={p.id}>{i ? ", " : ""}<Link href={playerHref(p.id, p.name)} className={mine.has(p.id) ? "text-muted-foreground hover:text-brand" : "font-medium hover:text-brand"}>{p.name}</Link></span>
                ))}
              </p>
            ))}
            <p className="text-[11px] text-muted-foreground">Squad at the GW{f.gw} deadline{f.chip === "FH" ? " (the team they go back to after their Free Hit)" : ""}. Bold: players you don&apos;t own. You share {f.shared} of 15.</p>
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <h3 className="text-sm font-semibold">Gap check</h3>
            {!mine.size ? <p className="mt-1 text-sm text-muted-foreground">Connect your FPL team in <Link href="/settings#team" className="text-brand hover:underline">Settings</Link> to compare.</p>
              : pro ? <div className="mt-1"><GapCheck moves={f.moves} allGain={f.allGain} ft={ft} bank={bank} nextGw={nextGw} userId={userId} manager={f.manager || "their"} mine={squad} /></div>
              : <p className="mt-1 text-sm text-muted-foreground">{f.moves.length} difference{f.moves.length === 1 ? "" : "s"} from your squad. <Link href="/pricing" className="text-brand hover:underline">Pro</Link> shows what each move is worth to our model, its hit and cost, and plans the ones you pick.</p>}
          </div>
        </>
      )}
    </section>
  );
}

function why(r: InfluencerRow, n: number) {
  const bits = [r.strength != null ? `squad ${r.strength.toFixed(1)} pts over 5 GWs` : "", r.rank ? `#${big(r.rank)} now` : "", r.top10k ? `${r.top10k} top-10k finish${r.top10k === 1 ? "" : "es"} in ${r.past.length} season${r.past.length === 1 ? "" : "s"}` : r.median ? `median finish #${big(r.median)}` : ""];
  return `${bits.filter(Boolean).join(", ")}${r.shared ? `; shares ${r.shared} of your 15` : ""} (priority ${r.priority} of 100, ${n} rated)`;
}
const big = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `${Math.round(v / 1e3)}k` : v.toLocaleString("en-GB"));

function Influencers({ rows, following }: { rows: InfluencerRow[]; following: Set<number> }) {
  const picks = rows.filter((r) => r.order && r.order <= 3).sort((a, b) => a.order! - b.order!);
  const rated = rows.filter((r) => r.priority != null).length;
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="font-display text-lg">FPL experts</h2>
      <p className="text-xs text-muted-foreground">{rows.length} well-known FPL creators with a checked rank record. Sort by any column; the app&apos;s priority comes first.</p>
      {picks.length ? (
        <div className="mt-3 rounded-xl border border-brand/40 bg-brand-soft/60 p-3">
          <h3 className="text-sm font-semibold">Our recommendation: follow these first</h3>
          <ol className="mt-1.5 space-y-1.5 text-sm">
            {picks.map((r) => (
              <li key={r.entry} className="flex items-start justify-between gap-3">
                <span className="min-w-0"><b>{r.order}. {r.name}</b> <span className="text-xs text-muted-foreground">{why(r, rated)}</span></span>
                <FollowButton entry={r.entry} following={following.has(r.entry)} name={r.name} />
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <div className="mt-4"><InfluencerTable rows={rows} following={[...following]} /></div>
      <Notes>
        <ul className="space-y-1">
          <li>• <b>Priority</b> (0–100): 40% squad strength + 30% rank now + 30% median finish over their last 5 seasons, each as a percentile among the {rows.length}. With fewer than 3 past seasons, rank now counts 60% (one great season is luck as often as skill).</li>
          <li>• <b>Squad</b>: our model&apos;s projected points for their best XI and captain over the next 5 GWs, from the squad they owned at the last deadline. It weighs most because the squad is what you&apos;d copy.</li>
          <li>• <b>Best</b> and <b>5-yr median</b>: their overall finishes in the last 5 seasons (FPL history; hover for each season). <b>Reach</b>: YouTube subscribers where known; X = mainly on X, count not checked.</li>
          <li>• Chosen on 23 Dec 2026 for reach plus record; team IDs from Fantasy Football Scout and Premier Fantasy Tools, checked against FPL. Not affiliated with or endorsed by any of them.</li>
        </ul>
      </Notes>
    </section>
  );
}

function Top({ list, following }: { list: TopManager[]; following: Set<number> }) {
  return (
    <details className="rounded-2xl border border-border bg-card p-4">
      <summary className="cursor-pointer text-sm font-semibold">Pick from the top 50 overall</summary>
      <ul className="mt-2 divide-y divide-border/60">
        {list.map((m) => (
          <li key={m.entry} className="flex items-center gap-3 py-2 text-sm">
            <span className="w-8 shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{m.rank}</span>
            <div className="min-w-0 flex-1">
              <Link href={`/experts/${m.entry}`} className="block truncate font-medium hover:text-brand">{m.manager}</Link>
              <span className="block truncate text-xs text-muted-foreground">{m.team} · {m.total.toLocaleString("en-GB")} pts</span>
            </div>
            <FollowButton entry={m.entry} following={following.has(m.entry)} name={m.manager} />
          </li>
        ))}
      </ul>
    </details>
  );
}

function Tabs({ tab }: { tab: Tab }) {
  return (
    <nav className="mt-4 flex gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1" aria-label="Experts views">
      {TABS.map(([k, label]) => (
        <Link key={k} href={k === "experts" ? "/experts" : `/experts?tab=${k}`} aria-current={tab === k ? "page" : undefined}
          className={`shrink-0 rounded-md px-3 py-1.5 text-sm font-medium ${tab === k ? "bg-brand-soft text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{label}</Link>
      ))}
    </nav>
  );
}

const ProLine = ({ what }: { what: string }) => (
  <p className="rounded-xl border border-brand/40 bg-card p-4 text-sm">{what} is part of <Link href="/pricing" className="text-brand hover:underline">Pro</Link>.</p>
);

export default async function ExpertsPage({ searchParams }: { searchParams: Promise<{ tab?: string; src?: string }> }) {
  const sp = await searchParams;
  const tab: Tab = TABS.some(([k]) => k === sp.tab) ? (sp.tab as Tab) : "experts";
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  const header = (
    <PageHeader title="Follow the experts">
      <ul>
        <li>• Experts: 20 FPL creators with their record and squad strength, our priority of whom to follow, and the picks from their latest videos</li>
        <li>• Top 1,000: what the overall top 1,000 (or the 20 experts) own, captain, buy and sell, and our verdict on each player you don&apos;t have</li>
        <li>• Following: any manager you follow, with a gap check of each difference from your team; plan the ones you like</li>
        <li>• Scoreboard: actual points for you, the experts, the top 1,000 and our Best XI</li>
        <li>• Tap a name for their pitch and what they&apos;re saying for the coming weeks. Squads are from the last deadline: FPL hides the next ones until it passes</li>
      </ul>
    </PageHeader>
  );
  const wrap = (body: React.ReactNode) => <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">{header}<Tabs tab={tab} />{body}</main>;
  if (!auth.user) return wrap(<p className="mt-4 text-sm text-muted-foreground"><Link href="/login" className="text-brand hover:underline">Log in</Link> to follow the experts.</p>);
  const userId = auth.user.id;

  const [{ access }, ctx, { data: followRows }] = await Promise.all([
    proAccess(sb), loadCtx(sb, userId), sb.from("follows").select("entry_id").eq("user_id", userId),
  ]);
  const following = new Set((followRows ?? []).map((r) => r.entry_id as number));
  const haveSquad = ctx.mine.length === 15;

  if (tab === "experts") {
    const [rows, tips] = await Promise.all([loadInfluencers(ctx), access ? loadTips(sb, { limit: 60 }) : Promise.resolve([])]);
    const names = new Map(INFLUENCERS.map((e) => [e.entry, e.name]));
    return wrap(
      <div className="mt-4 space-y-4">
        <Influencers rows={rows} following={following} />
        {access ? <><TipConsensus tips={tips} gw={ctx.nextGw} names={names} /><TipsFeed tips={tips} experts={INFLUENCERS} /></> : <ProLine what="What the experts are saying each week (the picks from their latest videos)" />}
      </div>,
    );
  }

  if (tab === "top") {
    if (!access) return wrap(<div className="mt-4"><ProLine what="What the top 1,000 and the experts own, captain, buy and sell, with our verdict" /></div>);
    const src = sp.src === "experts" ? "experts" : "top";
    const crowd = src === "experts" ? expertsCrowd(ctx, await loadInfluencers(ctx)) : await loadTopCrowd(sb, ctx);
    return wrap(
      <div className="mt-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs text-muted-foreground">Crowd:</span>
          {([["top", "Top 1,000 overall"], ["experts", "The 20 experts"]] as const).map(([k, l]) => (
            <Link key={k} href={k === "top" ? "/experts?tab=top" : "/experts?tab=top&src=experts"} className={`rounded-full border px-3 py-1 text-xs ${src === k ? "border-brand bg-brand-soft" : "border-border text-muted-foreground hover:text-foreground"}`}>{l}</Link>
          ))}
        </div>
        {crowd ? <>
          <p className="text-xs text-muted-foreground">{src === "top" ? `${crowd.sample.toLocaleString("en-GB")} of today's top 1,000 managers, their GW${crowd.gw} teams (saved after each deadline).` : `The squads ${crowd.sample} experts held at the last deadline.`}</p>
          <CrowdView crowd={crowd} label={src === "top" ? "top 1,000" : "experts"} haveSquad={haveSquad} />
        </> : <p className="text-sm text-muted-foreground">The first top-1,000 snapshot is saved after the next refresh following a deadline.</p>}
      </div>,
    );
  }

  if (tab === "scoreboard") {
    const [rows, crowd] = await Promise.all([loadInfluencers(ctx), loadTopCrowd(sb, ctx)]);
    const board = await loadScoreboard(sb, ctx, rows, crowd);
    return wrap(<div className="mt-4"><Scoreboard gws={board.gws} rows={board.rows} /></div>);
  }

  const [followed, top] = await Promise.all([loadFollowed(sb, userId, ctx), topManagers().catch(() => [] as TopManager[])]);
  const mine = new Set(ctx.mine.map((p) => p.id));
  const limit = access ? MAX_FOLLOWS : FREE_FOLLOWS;
  return wrap(
    <div className="mt-4 space-y-4">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
        <div className="min-w-0">
          <h2 className="font-display text-lg">Follow a manager</h2>
          <p className="text-xs text-muted-foreground">Following {following.size} of {limit}{access ? "" : ` (Pro: ${MAX_FOLLOWS})`}. Search by team or manager name, or paste their team ID or FPL link.</p>
        </div>
        <AddTeam />
      </section>
      {top.length ? <Top list={top} following={following} /> : null}
      {followed.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {followed.map((f) => <Card key={f.entry} f={f} mine={mine} squad={ctx.mine} pro={access} ft={ctx.ft} bank={ctx.bank} nextGw={ctx.nextGw} userId={userId} />)}
        </div>
      ) : <p className="text-sm text-muted-foreground">You aren&apos;t following anyone yet. Pick an expert on the Experts tab, someone from the top 50, or add a team ID.</p>}
    </div>,
  );
}
