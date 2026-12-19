import Link from "next/link";
import { createServerSupabase } from "@/lib/supabase/server";
import { currentGw, loadAllNews, loadMyNews, loadPlayerNews, type FeedItem } from "@/lib/player-news";
import { PageHeader } from "@/components/shell";
import { DataFreshness } from "@/components/data-freshness";
import { MarkSeen, NewsLine, PlayerNews } from "@/components/player-news";
import { PlayerInfo } from "@/components/player-info";
import { playerHref } from "@/lib/player-slug";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta("/news", "FPL Injury & Player News", "Every FPL injury, suspension, return and key player article in one feed, newest first, with how each one changed the player's projected points.");
export const dynamic = "force-dynamic";

const VIEWS = [["mine", "My players"], ["squad", "My squad"], ["buys", "Planned buys"], ["all", "All players"]] as const;
type View = (typeof VIEWS)[number][0];

// The News tab: every alert and article about the user's squad, Free Hit team and planned buys, kept for good; and
// everyone's news (public). ?player=<id> (where a single-player alert opens) puts that player's news on top.
export default async function NewsPage({ searchParams }: { searchParams: Promise<{ view?: string; player?: string }> }) {
  const sp = await searchParams;
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  const view: View = auth.user ? (VIEWS.find(([v]) => v === sp.view)?.[0] ?? "mine") : "all";
  const [gw, feed] = await Promise.all([currentGw(sb), view === "all" ? loadAllNews(sb) : loadMyNews(sb)]);
  const items = feed.filter((n) => (view === "squad" ? !n.reason?.startsWith("plan buys") : view === "buys" ? n.reason?.startsWith("plan buys") : true));

  const pid = Number(sp.player);
  const { data: focus } = Number.isInteger(pid) && pid > 0 ? await sb.from("players").select("fpl_id, web_name").eq("fpl_id", pid).maybeSingle() : { data: null };
  const focusNews = focus ? await loadPlayerNews(sb, focus.fpl_id) : undefined;

  // Gameweek → player → his items, so several articles on one story read as one card.
  const weeks = new Map<number | null, Map<number, FeedItem[]>>();
  for (const n of items) {
    const week = weeks.get(n.gw) ?? new Map<number, FeedItem[]>();
    week.set(n.player_id, [...(week.get(n.player_id) ?? []), n]);
    weeks.set(n.gw, week);
  }
  const ordered = [...weeks.entries()].sort((a, b) => (b[0] ?? 0) - (a[0] ?? 0));

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6 sm:py-8">
      {focus ? (
        <div className="mb-4 rounded-xl border border-sky-400/40 bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-2xl">{focus.web_name}</h2>
            <Link href={playerHref(focus.fpl_id, focus.web_name)} className="text-xs text-brand hover:underline">Full player page</Link>
          </div>
          <PlayerNews key={focus.fpl_id} playerId={focus.fpl_id} initial={focusNews} />
        </div>
      ) : null}
      <PageHeader title="News">
        <ul>
          <li>• Injuries, returns and articles, newest first and kept for good</li>
          <li>• {auth.user ? "My players: your squad, your Free Hit team and the players your plan buys" : <><Link href="/login" className="text-brand hover:underline">Sign in</Link> to see only your own players&apos; news</>}</li>
          <li>• xPts: his projection just before and after the next update; other inputs such as odds can move it too</li>
          <li>• Each article line is written by AI from the article it links to; FPL status is FPL&apos;s own</li>
        </ul>
      </PageHeader>
      <DataFreshness />

      {auth.user ? (
        <nav aria-label="Filter news" className="mt-4 flex flex-wrap gap-2">
          {VIEWS.map(([v, label]) => (
            <Link
              key={v}
              href={v === "mine" ? "/news" : `/news?view=${v}`}
              aria-current={v === view ? "page" : undefined}
              className={`rounded-md border px-3 py-2 text-xs ${v === view ? "border-sky-400/60 bg-sky-400/10 font-semibold" : "border-border text-muted-foreground hover:text-foreground"}`}
            >
              {label}
            </Link>
          ))}
        </nav>
      ) : null}

      {ordered.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">
          {view === "all" ? "No news saved yet." : "No news about these players yet. New injuries, returns and articles appear here as they come in."}
        </p>
      ) : null}
      {ordered.map(([week, byPlayer]) => (
        <section key={week ?? "none"} className="mt-6">
          <h2 className="font-display text-xl">{week == null ? "Earlier" : week === gw ? `This gameweek (GW${week})` : `GW${week}`}</h2>
          <ul className="mt-2 space-y-2">
            {[...byPlayer.values()].map((list) => {
              const [top, ...rest] = list;
              const more = rest.filter((n) => n.unseen).length;
              return (
                <li key={top.player_id} className="rounded-lg border border-border bg-card p-3">
                  <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link href={playerHref(top.player_id, top.name)} className="font-semibold hover:underline">{top.name}</Link>
                    <span className="text-xs text-muted-foreground">{top.team}{top.reason ? ` · ${top.reason}` : ""}</span>
                    <PlayerInfo playerId={top.player_id} name={top.name} />
                    {top.unseen ? <span className="rounded bg-sky-600 px-1.5 text-[10px] font-bold uppercase leading-4 text-white">New</span> : null}
                    {top.sent ? <span className="ml-auto text-xs text-muted-foreground">Sent to you</span> : null}
                  </div>
                  <NewsLine n={top} />
                  {rest.length ? (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                        {rest.length} earlier update{rest.length === 1 ? "" : "s"}{more ? ` (${more} new)` : ""}
                      </summary>
                      <ul className="mt-2 space-y-3 border-l border-border pl-3">
                        {rest.map((n) => (
                          <li key={n.id}>
                            <NewsLine n={n} />
                            {n.sent ? <p className="text-xs text-muted-foreground">Sent to you</p> : null}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <MarkSeen ids={items.filter((n) => n.unseen).map((n) => n.id)} />
    </main>
  );
}
