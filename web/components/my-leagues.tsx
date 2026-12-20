import * as React from "react";
import Link from "next/link";
import { Notes } from "@/components/notes";
import { playerHref } from "@/lib/player-slug";
import { combineSwings, type LeagueSwing } from "@/lib/my-leagues";
import type { LeagueChoice, RivalView } from "@/lib/rivals";

// Rivals: the chosen mini-leagues side by side, then the players who help or hurt you most across them. Information
// only: the plan stays on the most expected points. Each league streams in on its own, so a slow one holds nothing up.

type Loading = { league: LeagueChoice; view: Promise<RivalView | null> };

export const pct = (v: number | null) => (v == null ? "—" : v < 1 && v > 0 ? "<1%" : v >= 99.5 ? ">99%" : `${Math.round(v)}%`);

async function LeagueRow({ item, access, open }: { item: Loading; access: boolean; open: boolean }) {
  const v = await item.view;
  const me = v?.rows.find((r) => r.me);
  if (!v || !me) return <Row league={item.league} open={open}><p className="mt-1 text-xs text-muted-foreground">FPL didn&apos;t answer for this league. Try again in a minute.</p></Row>;
  const gap = me.rank === 1 ? me.total - (v.rows[1]?.total ?? me.total) : me.total - v.rows[0].total;
  const stats: [string, React.ReactNode][] = [
    ["Rank", `${me.rank} of ${v.rows.length}`],
    [me.rank === 1 ? "Lead" : "Gap to 1st", me.rank === 1 ? `+${gap}` : gap],
    [`After GW${v.nextGw}`, me.projRank == null ? "—" : <span className={me.projRank < me.rank ? "text-emerald-300" : me.projRank > me.rank ? "text-rose-300" : ""}>{me.projRank}</span>],
    ["Chance to win", access ? pct(me.winPct) : "Pro"],
  ];
  return (
    <Row league={item.league} open={open}>
      <dl className="mt-2 grid grid-cols-4 gap-2">
        {stats.map(([l, x]) => (
          <div key={l} className="min-w-0">
            <dt className="text-[11px] leading-tight text-muted-foreground">{l}</dt>
            <dd className="font-mono text-base tabular-nums">{x}</dd>
          </div>
        ))}
      </dl>
    </Row>
  );
}

function Row({ league, open, children }: { league: LeagueChoice; open: boolean; children: React.ReactNode }) {
  return (
    <li className="border-t border-border/60 py-3 first:border-t-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 break-words font-semibold">{league.name}</span>
        {open ? <span className="shrink-0 text-xs text-muted-foreground">Open below</span>
          : <Link href={`/leagues?l=${league.id}`} className="shrink-0 text-xs text-brand hover:underline">Open</Link>}
      </div>
      {children}
    </li>
  );
}

function Swings({ title, list, many }: { title: string; list: LeagueSwing[]; many: boolean }) {
  return (
    <div className="min-w-0">
      <h3 className="text-sm font-semibold">{title}</h3>
      {list.length ? (
        <ul className="mt-1">
          {list.map((p) => (
            <li key={p.id} className="border-t border-border/60 py-2 text-sm first:border-t-0">
              <Link href={playerHref(p.id, p.name)} className="font-medium hover:text-brand">{p.name}</Link> <span className="text-xs text-muted-foreground">{p.team}</span>
              <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                {p.leagues.map((l) => (
                  <span key={l.name}>{many ? `${l.name} ` : ""}<b className={`font-mono tabular-nums ${l.impact > 0 ? "text-emerald-300" : "text-rose-300"}`}>{l.impact > 0 ? "+" : "−"}{Math.abs(l.impact).toFixed(1)}</b></span>
                ))}
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-sm text-muted-foreground">No one stands out this week.</p>}
    </div>
  );
}

async function KeyPlayers({ items }: { items: Loading[] }) {
  const views = (await Promise.all(items.map((i) => i.view))).filter((v): v is RivalView => !!v && v.rows.some((r) => r.me));
  if (!views.length) return null;
  const { helps, hurts } = combineSwings(views.map((v) => ({ name: v.league.name, swings: v.swings })));
  return (
    <div className="border-t border-border pt-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <Swings title="Help you when they score" list={helps} many={items.length > 1} />
        <Swings title="Hurt you when they score" list={hurts} many={items.length > 1} />
      </div>
      <Notes label="What the numbers mean" className="mt-2">
        Projected points each player is worth to you against your average rival in GW{views[0].nextGw}. The same player can help in one league and hurt in another. It shows who to watch, not who to buy or sell.
      </Notes>
    </div>
  );
}

export function MyLeagues({ items, access, openId }: { items: Loading[]; access: boolean; openId: number }) {
  return (
    <section data-tour="my-leagues" className="mt-5 rounded-2xl border border-border bg-card p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-lg">My leagues</h2>
        <Link href="/settings#play-style" className="shrink-0 text-xs text-brand hover:underline">{items.length ? "Change leagues" : "Choose leagues"}</Link>
      </div>
      {items.length ? (
        <>
          <ul className="mt-1">
            {items.map((i) => (
              <React.Suspense key={i.league.id} fallback={<Row league={i.league} open={i.league.id === openId}><p className="mt-1 text-xs text-muted-foreground" role="status">Loading…</p></Row>}>
                <LeagueRow item={i} access={access} open={i.league.id === openId} />
              </React.Suspense>
            ))}
          </ul>
          {access ? (
            <React.Suspense fallback={<p className="border-t border-border pt-3 text-xs text-muted-foreground" role="status">Finding the players who matter most…</p>}>
              <KeyPlayers items={items} />
            </React.Suspense>
          ) : null}
          <p className="mt-3 text-xs text-muted-foreground">Your plan stays on the most expected points, which wins mini-leagues most often.</p>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">See several leagues side by side: set your goal to &quot;Beat my mini-league&quot; and tick the ones you want to win.</p>
      )}
    </section>
  );
}
