import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { createServerSupabase } from "@/lib/supabase/server";
import { proAccess } from "@/lib/billing";
import { FREE_FOLLOWS, MAX_FOLLOWS, loadFollowing, topManagers, type Followed, type InfluencerRow, type TopManager } from "@/lib/follow";
import { AddTeam, FollowButton, GapCheck, InfluencerTable } from "@/components/follow";
import { Notes } from "@/components/notes";
import { playerHref } from "@/lib/player-slug";

export const dynamic = "force-dynamic";
export const metadata = { title: "Follow the experts", robots: { index: false } };

// Follow the experts, phase 1 (lib/follow.ts): follow any FPL manager by team ID or from the top of the overall
// table, see their squad, and a gap check of where they differ from you, judged by our model.

const rankText = (r: number | null) => (r ? `#${r.toLocaleString("en-GB")}` : "–");

function Card({ f, mine, pro, ft, bank, nextGw, userId }: { f: Followed; mine: Set<number>; pro: boolean; ft: number; bank: number; nextGw: number | null; userId: string }) {
  const byPos = ["GK", "DEF", "MID", "FWD"].map((pos) => [pos, f.squad.filter((p) => p.pos === pos)] as const);
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-display text-lg">{f.manager || `Team ${f.entry}`}</h2>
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
              : pro ? <div className="mt-1"><GapCheck moves={f.moves} allGain={f.allGain} ft={ft} bank={bank} nextGw={nextGw} userId={userId} manager={f.manager || "their"} /></div>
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
              <span className="block truncate font-medium">{m.manager}</span>
              <span className="block truncate text-xs text-muted-foreground">{m.team} · {m.total.toLocaleString("en-GB")} pts</span>
            </div>
            <FollowButton entry={m.entry} following={following.has(m.entry)} name={m.manager} />
          </li>
        ))}
      </ul>
    </details>
  );
}

export default async function ExpertsPage() {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  const header = (
    <PageHeader title="Follow the experts">
      <ul>
        <li>• 20 FPL experts with their record and squad strength; sort by any column, or follow our priority</li>
        <li>• Follow any FPL manager: an expert, a top-ranked one, a friend, anyone with a team ID</li>
        <li>• See their squad and captain, and a gap check: each difference from your team, what our model thinks it&apos;s worth over the next 5 GWs, and its hit</li>
        <li>• Plan the moves you like in the Planner; nothing changes in FPL until you make it there</li>
        <li>• Squads are from the last deadline: FPL hides the next ones until it passes</li>
      </ul>
    </PageHeader>
  );
  const wrap = (body: React.ReactNode) => <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">{header}{body}</main>;
  if (!auth.user) return wrap(<p className="mt-4 text-sm text-muted-foreground"><Link href="/login" className="text-brand hover:underline">Log in</Link> to follow managers.</p>);

  const [{ access }, page, top] = await Promise.all([
    proAccess(sb),
    loadFollowing(sb, auth.user.id),
    topManagers().catch(() => [] as TopManager[]),
  ]);
  const following = new Set(page.followed.map((f) => f.entry));
  const mine = new Set(page.mine);
  const limit = access ? MAX_FOLLOWS : FREE_FOLLOWS;

  return wrap(
    <div className="mt-5 space-y-4">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
        <div className="min-w-0">
          <h2 className="font-display text-lg">Follow a manager</h2>
          <p className="text-xs text-muted-foreground">Following {following.size} of {limit}{access ? "" : ` (Pro: ${MAX_FOLLOWS})`}. The team ID is the number in their FPL points page address.</p>
        </div>
        <AddTeam />
      </section>
      <Influencers rows={page.influencers} following={following} />
      {top.length ? <Top list={top} following={following} /> : null}
      {page.followed.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {page.followed.map((f) => <Card key={f.entry} f={f} mine={mine} pro={access} ft={page.ft} bank={page.bank} nextGw={page.nextGw} userId={auth.user!.id} />)}
        </div>
      ) : <p className="text-sm text-muted-foreground">You aren&apos;t following anyone yet. Pick someone from the top 50, or add a team ID.</p>}
    </div>,
  );
}
