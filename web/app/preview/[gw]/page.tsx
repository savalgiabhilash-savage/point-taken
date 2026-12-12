import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { loadPreview, previewGws, type Card } from "@/lib/preview";
import { ShareButtons } from "@/components/share-buttons";
import { SITE } from "@/lib/seo";

// One gameweek's preview (lib/preview.ts). Written once ~2 days before the deadline, so cache for an hour.
export const revalidate = 3600;
export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ gw: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { gw } = await params;
  const p = await loadPreview(Number(gw)).catch(() => null);
  const title = p?.title ?? `FPL GW${gw} preview`;
  const description = p?.intro.slice(0, 160) ?? `FPL gameweek ${gw} preview: captains, transfers, differentials, fixtures and injuries.`;
  return {
    title, description, alternates: { canonical: `/preview/${gw}` },
    openGraph: { type: "article", siteName: "Point Taken", url: `/preview/${gw}`, title: `${title} · Point Taken`, description },
    twitter: { card: "summary_large_image", title: `${title} · Point Taken`, description },
  };
}

function Table({ title, rows }: { title: string; rows: Card[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <div className="bg-muted/40 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</div>
      <table className="w-full text-sm">
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="border-t border-border/60">
              <td className="px-3 py-1.5">{r.name} <span className="text-xs text-muted-foreground">{r.team} · {r.pos}</span></td>
              <td className="px-3 py-1.5 text-xs text-muted-foreground">{r.opponent}</td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums">{r.projected.toFixed(1)}</td>
              <td className="px-3 py-1.5 text-right text-xs text-muted-foreground">{r.price} · {r.owned}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function PreviewPage({ params }: Props) {
  const { gw: raw } = await params;
  const gw = Number(raw);
  if (!Number.isInteger(gw) || gw < 1 || gw > 38) notFound();
  const [p, all] = await Promise.all([loadPreview(gw), previewGws()]);
  if (!p) notFound();
  const jsonLd = { "@context": "https://schema.org", "@type": "Article", headline: p.title, datePublished: p.created_at, author: { "@type": "Organization", name: "Point Taken" }, url: `${SITE}/preview/${gw}` };

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6 sm:py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <p className="text-xs font-semibold uppercase tracking-widest text-brand">Gameweek {gw} preview</p>
      <h1 className="font-display mt-1 text-3xl sm:text-4xl">{p.title.replace(/^GW\d+ preview:\s*/i, "")}</h1>
      <p className="mt-3 text-base text-muted-foreground">{p.intro}</p>
      <div className="mt-4"><ShareButtons url={`${SITE}/preview/${gw}`} text={p.title} /></div>

      <article className="mt-8 space-y-6">
        {p.sections.map((s) => (
          <section key={s.heading}>
            <h2 className="font-display text-xl">{s.heading}</h2>
            <p className="mt-1.5 leading-relaxed">{s.body}</p>
          </section>
        ))}
      </article>

      <section className="mt-8 space-y-3">
        <h2 className="font-display text-xl">The numbers behind it</h2>
        {p.facts.captains?.length ? <Table title={`Top projected, GW${gw}`} rows={p.facts.captains} /> : null}
        {p.facts.differentials?.length ? <Table title="Under 10% owned" rows={p.facts.differentials} /> : null}
        <p className="text-xs text-muted-foreground">
          Written by Claude from Point Taken&apos;s projections at {new Date(p.created_at).toUTCString().slice(0, 22)} UTC, and checked: every number in the text
          matches these. Projections update every 2 hours, so the <Link href="/players" className="text-brand hover:underline">Players</Link> page may differ by the deadline. Injury news is from the official FPL data.
        </p>
      </section>

      <div className="mt-6 flex flex-wrap gap-2">
        <Link href="/rate" className="rounded-md bg-grad px-4 py-2 text-sm font-bold">Rate my team</Link>
        <Link href="/best" className="rounded-md border border-border px-4 py-2 text-sm">This week&apos;s Best XI</Link>
      </div>
      {all.length > 1 ? (
        <nav className="mt-8 flex flex-wrap gap-1.5 text-sm" aria-label="Other previews">
          {all.map((g) => <Link key={g} href={`/preview/${g}`} className={`rounded-md border px-2.5 py-1 ${g === gw ? "border-brand bg-brand-soft" : "border-border text-muted-foreground"}`}>GW{g}</Link>)}
        </nav>
      ) : null}
    </main>
  );
}
