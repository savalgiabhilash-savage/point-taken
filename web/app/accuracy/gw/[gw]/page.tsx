import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Crown } from "lucide-react";
import { loadGwReview, scoredGws, type ReviewPlayer } from "@/lib/gw-review";
import { playerHref } from "@/lib/player-slug";
import { ShareButtons } from "@/components/share-buttons";
import { APP_SITE as SITE } from "@/lib/hosts"; // pages of the app host (lib/hosts.ts)

// "We said / it happened": one finished gameweek, our pre-deadline predictions against actual points.
// Results don't change once scored, so cache for a day.
export const revalidate = 86400;
export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ gw: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { gw } = await params;
  const title = `FPL GW${gw}: what we predicted vs what happened`;
  const description = `Point Taken's GW${gw} predictions against actual FPL points: the Best XI, the captain, top picks, hits and misses. No edits after the fact.`;
  return {
    title, description,
    alternates: { canonical: `/accuracy/gw/${gw}` },
    openGraph: { type: "article", siteName: "Point Taken", url: `/accuracy/gw/${gw}`, title: `${title} · Point Taken`, description },
    twitter: { card: "summary_large_image", title: `${title} · Point Taken`, description },
  };
}

function Row({ p, note }: { p: ReviewPlayer; note?: string }) {
  const diff = p.actual - p.predicted;
  return (
    <Link href={playerHref(p.id, p.name)} className="flex items-center gap-2 rounded-md border border-border bg-background/50 px-3 py-2 text-sm hover:border-brand/50">
      <span className="w-9 rounded bg-muted px-1 py-0.5 text-center text-[10px] font-semibold">{p.pos}</span>
      <span className="flex-1 truncate">{p.name} <span className="text-muted-foreground">· {p.team}</span>{note ? <span className="ml-1 text-xs text-muted-foreground">{note}</span> : null}</span>
      <span className="w-14 text-right font-mono text-xs text-muted-foreground">{p.predicted.toFixed(1)}</span>
      <span className="w-10 text-right font-mono">{p.actual}</span>
      <span className={`w-12 text-right font-mono text-xs ${diff >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{diff >= 0 ? "+" : ""}{diff.toFixed(1)}</span>
    </Link>
  );
}

function Head() {
  return (
    <div className="flex gap-2 px-3 text-[10px] uppercase tracking-wide text-muted-foreground">
      <span className="flex-1">Player</span><span className="w-14 text-right">We said</span><span className="w-10 text-right">Got</span><span className="w-12 text-right">Diff</span>
    </div>
  );
}

export default async function GwReviewPage({ params }: Props) {
  const { gw: raw } = await params;
  const gw = Number(raw);
  if (!Number.isInteger(gw) || gw < 1 || gw > 38) notFound();
  const [r, all] = await Promise.all([loadGwReview(gw), scoredGws()]);
  if (!r) notFound();

  const xi = r.xi;
  const starters = xi?.players.filter((p) => p.start) ?? [];
  const capPts = r.captain ? r.captain.actual * 2 : null;
  const verdict = xi ? (xi.actual >= xi.predicted ? "beat" : "fell short of") : null;
  const text = xi
    ? `GW${gw}: our Best XI projected ${xi.predicted.toFixed(0)} pts and scored ${xi.actual.toFixed(0)}. Every prediction, checked against real points:`
    : `GW${gw}: our FPL predictions vs what actually happened:`;

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6 sm:py-8">
      <nav className="text-xs text-muted-foreground"><Link href="/accuracy" className="hover:text-foreground">Accuracy</Link> › GW{gw}</nav>
      <div className="lp-glass lp-border mt-3 p-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-brand">We said / it happened</p>
        <h1 className="font-display mt-1 text-4xl sm:text-5xl">Gameweek {gw}</h1>
        {xi ? (
          <div className="mt-5 grid grid-cols-3 gap-3 text-center">
            <div className="rounded-lg border border-border bg-card p-3"><div className="text-[11px] text-muted-foreground">Best XI: we said</div><div className="font-display text-3xl">{xi.predicted.toFixed(0)}</div></div>
            <div className="rounded-lg border border-border bg-card p-3"><div className="text-[11px] text-muted-foreground">It scored</div><div className="font-display text-grad text-3xl">{xi.actual.toFixed(0)}</div></div>
            <div className="rounded-lg border border-border bg-card p-3"><div className="text-[11px] text-muted-foreground">Captain {r.captain?.name}</div><div className="font-display text-3xl">{capPts ?? "—"}</div></div>
          </div>
        ) : null}
        <p className="mt-4 text-sm text-muted-foreground">
          {xi ? <>The Best XI {verdict} its projection by {Math.abs(xi.actual - xi.predicted).toFixed(0)} pts. </> : null}
          Our top {20} picks averaged <b className="text-foreground">{r.top20.ours.toFixed(1)}</b> pts; the 20 best scorers that week averaged {r.top20.ceiling.toFixed(1)} (the ceiling nobody hits).
        </p>
        <div className="mt-4"><ShareButtons url={`${SITE}/accuracy/gw/${gw}`} text={text} /></div>
      </div>

      <section className="mt-8 grid gap-6 md:grid-cols-2">
        <div>
          <h2 className="font-display text-xl">Hits</h2>
          <p className="text-xs text-muted-foreground">Our top-20 picks who scored most</p>
          <div className="mt-2 space-y-1.5"><Head />{r.hits.map((p) => <Row key={p.id} p={p} />)}</div>
        </div>
        <div>
          <h2 className="font-display text-xl">Misses</h2>
          <p className="text-xs text-muted-foreground">Our top-20 picks who scored least</p>
          <div className="mt-2 space-y-1.5"><Head />{r.misses.map((p) => <Row key={p.id} p={p} />)}</div>
        </div>
      </section>
      {r.missed ? (
        <section className="mt-6">
          <h2 className="font-display text-xl">The one we didn&apos;t see coming</h2>
          <p className="text-xs text-muted-foreground">The week&apos;s best scorer outside our top 50</p>
          <div className="mt-2 space-y-1.5"><Head /><Row p={r.missed} /></div>
        </section>
      ) : null}

      {starters.length ? (
        <section className="mt-8">
          <h2 className="font-display text-xl">The Best XI, player by player</h2>
          <div className="mt-2 space-y-1.5">
            <Head />
            {starters.map((p) => (
              <div key={p.id} className="relative">
                <Row p={p} note={p.captain ? "(C, points doubled in the total)" : undefined} />
                {p.captain ? <Crown className="absolute -left-1 -top-1 size-3.5 text-brand" aria-label="Captain" /> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <nav className="mt-8 flex flex-wrap gap-1.5 text-sm" aria-label="Other gameweeks">
        {all.map((g) => (
          <Link key={g} href={`/accuracy/gw/${g}`} className={`rounded-md border px-2.5 py-1 ${g === gw ? "border-brand bg-brand-soft" : "border-border text-muted-foreground hover:text-foreground"}`}>GW{g}</Link>
        ))}
      </nav>
      <p className="mt-4 text-xs text-muted-foreground">Predictions are the last ones made before the deadline, stored then and never edited. Full numbers on the <Link href="/accuracy" className="text-brand hover:underline">Accuracy</Link> page.</p>
    </main>
  );
}
