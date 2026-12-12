import type { Metadata } from "next";
import Link from "next/link";
import { ChancePicker } from "@/components/chance-picker";
import { notFound, permanentRedirect } from "next/navigation";
import { ExternalLink, Scale } from "lucide-react";
import { FutCard } from "@/components/fut-card";
import { fdrClass } from "@/lib/fdr";
import { idFromSlug, loadPlayerPage, playerHref, slugify } from "@/lib/player-page";
import { SITE } from "@/lib/seo";

// Public player page: card, projected points for the next 5 GWs and what they're made of, the model's
// reasoning (same as the "i" pop-up), fixtures and news. Cached for 30 min (the data refreshes every 2 h).
export const revalidate = 1800;
export function generateStaticParams() {
  return []; // built on first visit, then cached
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const id = idFromSlug(slug);
  const d = id ? await loadPlayerPage(id) : null;
  if (!d) return { title: "Player not found", robots: { index: false } };
  const path = playerHref(d.id, d.name);
  const xp5 = d.card ? ` ${d.card.xp5.toFixed(1)} projected points over the next 5 gameweeks.` : "";
  const title = `${d.fullName} FPL Projections, Fixtures & Price`;
  const description = `${d.fullName} (${d.teamName}, £${d.season.price.toFixed(1)}m):${xp5} How each number is built, fixtures, minutes, news and how he compares.`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "profile", siteName: "Point Taken", url: path, title: `${title} · Point Taken`, description },
    twitter: { card: "summary_large_image", title: `${title} · Point Taken`, description },
  };
}

const SENT: Record<string, string> = { positive: "text-emerald-300", negative: "text-rose-300", neutral: "text-muted-foreground" };

export default async function PlayerPage({ params }: Props) {
  const { slug } = await params;
  const id = idFromSlug(slug);
  if (!id) notFound();
  const d = await loadPlayerPage(id);
  if (!d) notFound();
  if (slug !== `${d.id}-${slugify(d.name)}`) permanentRedirect(playerHref(d.id, d.name));

  const c = d.card;
  const maxXp = Math.max(1, ...d.rows.map((r) => r.xp));
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: d.fullName,
    affiliation: d.teamName ? { "@type": "SportsTeam", name: d.teamName } : undefined,
    url: `${SITE}${playerHref(d.id, d.name)}`,
  };

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <nav className="text-xs text-muted-foreground"><Link href="/players" className="hover:text-foreground">Players</Link> › {d.name}</nav>

      <section className="mt-4 grid gap-6 md:grid-cols-[230px_1fr]">
        <div className="mx-auto w-full max-w-[230px]">{c ? <FutCard p={c} /> : null}</div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-brand">{c?.pos ?? ""} · {d.teamName}</p>
          <h1 className="font-display mt-1 text-4xl sm:text-5xl">{d.fullName}</h1>
          {d.fplNews ? <p className="mt-2 rounded-md border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">{d.fplNews}</p> : null}
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Next GW xPts", c ? c.xp1.toFixed(1) : "—"],
              ["Next 5 GWs xPts", c ? c.xp5.toFixed(1) : "—"],
              ["Chance to start", c ? `${Math.round(c.start * 100)}%` : "—"],
              [`Rank (${c?.pos ?? "pos"})`, d.posRank ? `${d.posRank} of ${d.posCount}` : "—"],
              ["Price", `£${d.season.price.toFixed(1)}m`],
              ["Owned by", `${d.season.own.toFixed(1)}%`],
              ["Season points", String(d.season.points)],
              ["Form", d.season.form.toFixed(1)],
            ].map(([l, v]) => (
              <div key={l} className="rounded-lg border border-border bg-card p-3">
                <div className="text-[11px] text-muted-foreground">{l}</div>
                <div className="mt-0.5 font-mono text-lg">{v}</div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href={`/compare?p=${d.id}`} className="press bg-grad inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-semibold"><Scale className="size-4" /> Compare with others</Link>
            <Link href="/players" className="rounded-md border border-border px-4 py-2 text-sm">All players</Link>
          </div>
        </div>
      </section>

      {d.rows.length ? (
        <section className="mt-10">
          <h2 className="font-display text-2xl">Projected points, next 5 gameweeks</h2>
          <p className="mt-1 text-sm text-muted-foreground">Expected points (xPts) for each gameweek and what they&apos;re made of. A double gameweek adds both games; a blank shows —. The likely range comes from 2,000 simulated games; in 89,550 past player-gameweeks, 8–9 in 10 results landed inside it.</p>
          {d.rows[0]?.range?.p_ge?.length ? (
            <div className="mt-4"><ChancePicker pGe={d.rows[0].range.p_ge} gw={d.rows[0].gw} name={d.name} /></div>
          ) : null}
          <div className="mt-4 space-y-2">
            {d.rows.map((r) => (
              <div key={r.gw} className="rounded-lg border border-border bg-card p-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="w-12 font-semibold">GW{r.gw}</span>
                  <span className={`rounded px-2 py-0.5 text-xs font-medium ${fdrClass(r.fdr)}`}>{r.opp}</span>
                  <div className="h-2 min-w-24 flex-1 overflow-hidden rounded-full bg-muted">
                    <div className="bg-grad h-full rounded-full" style={{ width: `${(r.xp / maxXp) * 100}%` }} />
                  </div>
                  <span className="w-12 text-right font-mono text-lg">{r.xp.toFixed(1)}</span>
                </div>
                {r.range && r.xp > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                    <span>Likely range <span className="font-mono text-foreground">{Math.round(r.range.p10)}–{Math.round(r.range.p90)}</span> pts</span>
                    <span>10+ pts <span className="font-mono text-foreground">{Math.round(r.range.p_haul * 100)}%</span></span>
                    <span>2 or fewer <span className="font-mono text-foreground">{Math.round(r.range.p_blank * 100)}%</span></span>
                  </div>
                ) : null}
                {r.parts.length ? (
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                    {r.parts.map((x) => <span key={x.label} className="rounded border border-border px-1.5 py-0.5">{x.label} {x.value > 0 ? "+" : ""}{x.value.toFixed(2)}</span>)}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {d.insight?.sections.length ? (
        <section className="mt-10">
          <h2 className="font-display text-2xl">How the model sees him</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {d.insight.sections.map((s) => (
              <div key={s.title} className="rounded-lg border border-border bg-card p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{s.title}</h3>
                <ul className="mt-2 space-y-1 text-sm">
                  {s.bullets.map((b, i) => <li key={i} className="flex gap-2"><span className="text-brand">•</span><span>{b}</span></li>)}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {d.news.length ? (
        <section className="mt-10">
          <h2 className="font-display text-2xl">Latest news</h2>
          <p className="mt-1 text-sm text-muted-foreground">Headlines summarised and rated by AI; advisory only, always with the source.</p>
          <ul className="mt-3 space-y-2">
            {d.news.map((n, i) => (
              <li key={i} className="rounded-lg border border-border bg-card p-3 text-sm">
                <span className={SENT[n.sentiment ?? "neutral"] ?? ""}>{n.summary}</span>
                {n.url ? (
                  <a href={n.url} target="_blank" rel="nofollow noopener noreferrer" className="ml-2 inline-flex items-center gap-1 text-xs text-brand hover:underline">
                    {n.source ?? "Source"} <ExternalLink className="size-3" />
                  </a>
                ) : null}
                {n.at ? <span className="ml-2 text-xs text-muted-foreground">{new Date(n.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="lp-glass mt-10 flex flex-col items-center gap-3 p-6 text-center">
        <p className="font-display text-2xl">Should he be in your team?</p>
        <p className="max-w-md text-sm text-muted-foreground">Connect your FPL team and Point Taken plans your transfers, captain and chips around players like {d.name}. Free.</p>
        <div className="flex gap-2">
          <Link href="/login" className="press bg-grad glow rounded-md px-5 py-2.5 text-sm font-semibold">Start free</Link>
          <Link href="/rate" className="rounded-md border border-border px-5 py-2.5 text-sm">Rate my team</Link>
        </div>
      </div>
    </main>
  );
}
