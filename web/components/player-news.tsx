"use client";

import * as React from "react";
import { ExternalLink } from "lucide-react";
import { LocalTime } from "@/components/local-time";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { splitNews, type NewsEvent, type PlayerNewsData } from "@/lib/player-news";

const KIND: Record<NewsEvent["kind"], { label: string; cls: string }> = {
  flag: { label: "FPL status", cls: "bg-amber-400/15 text-amber-700 dark:text-amber-300" },
  return: { label: "Back", cls: "bg-emerald-400/15 text-emerald-700 dark:text-emerald-300" },
  article: { label: "Article", cls: "bg-sky-400/15 text-sky-700 dark:text-sky-300" },
};

/** One news event: what happened (for an article, what that article reports, then its headline), FPL's note, his projection before and after, and who says so and when. */
export function NewsLine({ n, compact }: { n: NewsEvent; compact?: boolean }) {
  const k = KIND[n.kind];
  // Before 2026-12-19 an article item summed up several headlines at once; its link was just the newest of them.
  const blended = n.kind === "article" && !n.detail;
  const moved = n.xp_before != null && n.xp_after != null ? n.xp_after - n.xp_before : null;
  return (
    <div className="min-w-0 text-sm">
      <p className="break-words">
        <span className={`mr-2 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${k.cls}`}>{blended ? "Headlines" : k.label}</span>
        {n.title}
      </p>
      {n.detail && n.kind !== "article" ? <p className="mt-0.5 break-words text-muted-foreground">{n.detail}</p> : null}
      {/* compact: the old before -> after numbers read as a clash with today's projection, so only a real move shows, in words */}
      {compact && moved != null && Math.abs(moved) >= 0.05 ? (
        <p className="mt-0.5 text-xs text-muted-foreground">Changed his projection by {moved > 0 ? "+" : "−"}{Math.abs(moved).toFixed(1)} pts when it came out</p>
      ) : null}
      {!compact && moved != null ? (
        <p className="mt-0.5 text-xs">
          GW{n.xp_gw} xPts {Number(n.xp_before).toFixed(1)} → {Number(n.xp_after).toFixed(1)}{" "}
          <span className={moved <= -0.05 ? "text-rose-600 dark:text-rose-300" : moved >= 0.05 ? "text-emerald-600 dark:text-emerald-300" : "text-muted-foreground"}>
            ({Math.abs(moved) < 0.05 ? "no change" : `${moved > 0 ? "+" : "−"}${Math.abs(moved).toFixed(1)}`})
          </span>
        </p>
      ) : null}
      <p className="mt-0.5 text-xs text-muted-foreground">
        {n.url ? (
          <a href={n.url} target="_blank" rel="nofollow noopener noreferrer" className="inline-flex max-w-full items-center gap-1 text-brand hover:underline">
            {blended ? `Several headlines, latest from ${n.source}` : n.detail ?? n.source} <ExternalLink aria-hidden className="size-3 shrink-0" />
          </a>
        ) : n.source}
        {n.url && !blended ? ` · ${n.source}` : null}
        {" · "}<LocalTime at={n.at} />
      </p>
    </div>
  );
}

/** A player's news, this gameweek's first: top of the "i" panel and the player page. Always fetched fresh;
 *  `initial` is what a cached page was built with. */
// compact (the "i" pop-up): only the latest story shows; the rest of this week's and older news fold under "More news".
export function PlayerNews({ playerId, initial, compact }: { playerId: number; initial?: PlayerNewsData; compact?: boolean }) {
  const [data, setData] = React.useState<PlayerNewsData | null>(initial ?? null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let on = true;
    fetch(`/api/player-news?id=${playerId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((d: PlayerNewsData) => on && setData(d))
      .catch(() => on && setFailed(true));
    return () => { on = false; };
  }, [playerId]);
  const split = data ? splitNews(data) : null;
  const s = split && compact ? { now: split.now.slice(0, 1), older: [...split.now.slice(1), ...split.older] } : split;
  return (
    <section className="mt-4 rounded-lg border border-border bg-background/40 p-3">
      <h3 className="text-xs font-medium uppercase tracking-wide text-brand">News this gameweek{data?.gw ? ` (GW${data.gw})` : ""}</h3>
      {s?.now.length ? (
        <ul className="mt-2 space-y-3">{s.now.map((n) => <li key={n.id}><NewsLine n={n} compact={compact} /></li>)}</ul>
      ) : (
        <p className="mt-1.5 text-sm text-muted-foreground">{s ? "No news this gameweek." : failed ? "Couldn't load his news." : "Loading news…"}</p>
      )}
      {s?.older.length ? (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">{compact ? "More news" : "Older news"} ({s.older.length})</summary>
          <ul className="mt-2 space-y-3">{s.older.map((n) => <li key={n.id}><NewsLine n={n} compact={compact} /></li>)}</ul>
        </details>
      ) : null}
    </section>
  );
}

const SEEN_EVENT = "pt-news-seen";

/** Marks the news on screen as seen (its "New" tags stay until the next visit). */
export function MarkSeen({ ids }: { ids: number[] }) {
  const key = ids.join(",");
  React.useEffect(() => {
    if (!key) return;
    void createBrowserSupabase()
      .from("user_news")
      .update({ seen_at: new Date().toISOString() })
      .in("news_id", key.split(",").map(Number))
      .then(() => window.dispatchEvent(new Event(SEEN_EVENT)));
  }, [key]);
  return null;
}

/** How many news items the signed-in user hasn't seen (0 when signed out). */
export function useUnseenNews(): number {
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    const sb = createBrowserSupabase();
    const load = async () => {
      const { data } = await sb.auth.getSession();
      if (!data.session) return setN(0);
      const { count } = await sb.from("user_news").select("news_id", { count: "exact", head: true }).is("seen_at", null);
      setN(count ?? 0);
    };
    void load();
    window.addEventListener(SEEN_EVENT, load);
    window.addEventListener("focus", load);
    return () => {
      window.removeEventListener(SEEN_EVENT, load);
      window.removeEventListener("focus", load);
    };
  }, []);
  return n;
}

/** The unread count beside the News tab. */
export function NewsBadge() {
  const n = useUnseenNews();
  if (!n) return null;
  return <span aria-label={`${n} unread`} className="ml-1.5 rounded-full bg-sky-600 px-1.5 text-[11px] font-bold leading-4 text-white">{n > 99 ? "99+" : n}</span>;
}
