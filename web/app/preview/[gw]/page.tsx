import type { Metadata } from "next";
import Link from "next/link";
import { PlayerLink } from "@/components/player-link";
import { LocalTime } from "@/components/local-time";
import { notFound } from "next/navigation";
import { ArrowRightLeft, CalendarDays, Crown, Gem, HeartPulse, type LucideIcon } from "lucide-react";
import { loadPreview, previewGws, type Card, type Flagged, type Preview, type Section, type SectionKey } from "@/lib/preview";
import { ShareButtons } from "@/components/share-buttons";
import { APP_SITE as SITE } from "@/lib/hosts"; // pages of the app host (lib/hosts.ts)

// One gameweek's preview (lib/preview.ts). Claude writes a takeaway + short bullets per section; the charts, cards and
// tables are drawn here from the facts pack those words were checked against. Written once ~2 days before the deadline.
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

const META: Record<SectionKey, { title: string; Icon: LucideIcon; tint: string }> = {
  captains: { title: "Captains", Icon: Crown, tint: "text-amber-300 bg-amber-400/10 border-amber-400/30" },
  transfers: { title: "Transfers in", Icon: ArrowRightLeft, tint: "text-cyan-300 bg-cyan-400/10 border-cyan-400/30" },
  differentials: { title: "Differentials", Icon: Gem, tint: "text-violet-300 bg-violet-400/10 border-violet-400/30" },
  fixtures: { title: "Fixtures", Icon: CalendarDays, tint: "text-sky-300 bg-sky-400/10 border-sky-400/30" },
  injuries: { title: "Injuries & doubts", Icon: HeartPulse, tint: "text-rose-300 bg-rose-400/10 border-rose-400/30" },
};
const pct = (s: string) => Number.parseFloat(s) || 0;

function Words({ s }: { s?: Section }) {
  if (!s) return null;
  if (s.body) return <p className="text-sm leading-relaxed text-muted-foreground">{s.body}</p>;
  return (
    <div>
      {s.takeaway ? <p className="font-semibold">{s.takeaway}</p> : null}
      <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
        {(s.bullets ?? []).map((b, i) => (
          <li key={i} className="flex gap-2"><span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-brand" />{b}</li>
        ))}
      </ul>
    </div>
  );
}

function Block({ k, s, children }: { k: SectionKey; s?: Section; children: React.ReactNode }) {
  const m = META[k];
  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-center gap-2.5">
        <span className={`grid size-9 place-items-center rounded-xl border ${m.tint}`}><m.Icon className="size-[18px]" /></span>
        <h2 className="font-display text-xl">{m.title}</h2>
      </div>
      <div className="mt-4 grid gap-5 md:grid-cols-[1fr_1.15fr]">
        <Words s={s} />
        <div>{children}</div>
      </div>
    </section>
  );
}

// Horizontal bars: projected points, the leader crowned.
function CaptainBars({ rows }: { rows: Card[] }) {
  const max = Math.max(...rows.map((r) => r.projected), 1);
  return (
    <div className="space-y-2.5">
      {rows.map((r, i) => (
        <div key={r.name}>
          <div className="flex items-baseline justify-between text-sm">
            <span className="flex items-center gap-1.5 font-medium">{i === 0 ? <Crown className="size-3.5 text-amber-300" /> : null}<Name p={r} /> <span className="text-xs text-muted-foreground">{r.opponent}</span></span>
            <span className="font-mono tabular-nums">{r.projected.toFixed(1)}</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
            <div className={`h-full rounded-full ${i === 0 ? "bg-grad" : "bg-brand/50"}`} style={{ width: `${(100 * r.projected) / max}%` }} />
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">{r.price} · {r.owned} owned</div>
        </div>
      ))}
    </div>
  );
}

function PositionPicks({ by }: { by: Record<string, Card[]> }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {["GK", "DEF", "MID", "FWD"].map((pos) => (
        <div key={pos} className="rounded-xl border border-border/70 bg-background/40 p-2.5">
          <div className="text-[10px] font-bold uppercase tracking-widest text-brand">{pos}</div>
          {(by[pos] ?? []).map((c) => (
            <div key={c.name} className="mt-1.5 flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate"><Name p={c} /> <span className="text-[11px] text-muted-foreground">{c.price}</span></span>
              <span className="font-mono text-xs tabular-nums text-foreground">{c.projected.toFixed(1)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// Ownership meters on a 0–10% scale (all differentials are under 10%).
function DiffMeters({ rows }: { rows: Card[] }) {
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.name} className="flex items-center gap-3 text-sm">
          <span className="w-28 shrink-0 truncate font-medium"><Name p={r} /></span>
          <div className="flex-1">
            <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-violet-400/80" style={{ width: `${Math.min(100, pct(r.owned) * 10)}%` }} /></div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">{r.owned} owned · {r.opponent}</div>
          </div>
          <span className="w-10 text-right font-mono tabular-nums">{r.projected.toFixed(1)}</span>
        </div>
      ))}
      <div className="text-right text-[10px] uppercase tracking-wide text-muted-foreground">projected pts</div>
    </div>
  );
}

function FixtureGrid({ f }: { f: Preview["facts"] }) {
  const dbl = new Set(f.double_gameweek_teams ?? []);
  return (
    <div>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {(f.fixtures ?? []).map((x, i) => {
          const [h, a] = x.split(" v ");
          return (
            <div key={i} className="flex items-center justify-center gap-1.5 rounded-lg border border-border/70 bg-background/40 px-2 py-1.5 text-sm font-semibold">
              <span className={dbl.has(h) ? "text-amber-300" : ""}>{h}</span><span className="text-xs font-normal text-muted-foreground">v</span><span className={dbl.has(a) ? "text-amber-300" : ""}>{a}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
        <span className="rounded-full border border-border px-2 py-0.5">Doubles: {f.double_gameweek_teams?.length ? f.double_gameweek_teams.join(", ") : "none"}</span>
        <span className="rounded-full border border-border px-2 py-0.5">Blanks: {f.blank_teams?.length ? f.blank_teams.join(", ") : "none"}</span>
      </div>
    </div>
  );
}

function chanceTone(c: string | null) {
  const v = c == null ? null : pct(c);
  if (v == null) return "border-border text-muted-foreground";
  if (v <= 25) return "border-rose-400/50 bg-rose-500/10 text-rose-300";
  if (v <= 50) return "border-amber-400/50 bg-amber-500/10 text-amber-300";
  return "border-yellow-300/50 bg-yellow-400/10 text-yellow-800 dark:text-yellow-200";
}

function InjuryList({ rows }: { rows: Flagged[] }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No player owned by 5% or more is flagged.</p>;
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.name} className="flex items-start gap-3 rounded-xl border border-border/70 bg-background/40 p-2.5">
          <span className={`grid size-11 shrink-0 place-items-center rounded-full border text-xs font-bold tabular-nums ${chanceTone(r.chance_of_playing)}`}>{r.chance_of_playing ?? "?"}</span>
          <div className="min-w-0 text-sm">
            <div className="font-medium"><Name p={r} /> <span className="text-xs text-muted-foreground">{r.team} · {r.owned} owned</span></div>
            <div className="text-xs text-muted-foreground">{r.news || "Flagged by FPL"}</div>
          </div>
        </div>
      ))}
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">chance of playing, from FPL</div>
    </div>
  );
}

const Name = ({ p }: { p: { id?: number; name: string } }) => (p.id ? <PlayerLink id={p.id} name={p.name} /> : <>{p.name}</>);

export default async function PreviewPage({ params }: Props) {
  const { gw: raw } = await params;
  const gw = Number(raw);
  if (!Number.isInteger(gw) || gw < 1 || gw > 38) notFound();
  const [p, all] = await Promise.all([loadPreview(gw), previewGws()]);
  if (!p) notFound();
  const f = p.facts;
  const sec = (k: SectionKey) => p.sections.find((s) => s.key === k);
  const legacy = p.sections.every((s) => !s.key);
  const top = f.captains?.[0];
  const jsonLd = { "@context": "https://schema.org", "@type": "Article", headline: p.title, datePublished: p.created_at, author: { "@type": "Organization", name: "Point Taken" }, url: `${SITE}/preview/${gw}` };
  const tiles = [
    { label: "Top projection", value: top ? top.projected.toFixed(1) : "—", sub: top ? `${top.name} · ${top.opponent}` : "" },
    { label: "Fixtures", value: String(f.fixtures?.length ?? 0), sub: "this gameweek" },
    { label: "Doubles / blanks", value: `${f.double_gameweek_teams?.length ?? 0} / ${f.blank_teams?.length ?? 0}`, sub: "teams" },
    { label: "Flagged", value: String(f.flagged_owned_players?.length ?? 0), sub: "owned by 5%+" },
  ];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="lp-glass lp-border p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-brand">Gameweek {gw} preview</p>
        <h1 className="font-display mt-1 text-3xl sm:text-4xl">{p.title.replace(/^GW\d+ preview:\s*/i, "")}</h1>
        <p className="mt-2 max-w-3xl text-muted-foreground">{p.intro}</p>
        <div data-tour="preview" className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {tiles.map((t) => (
            <div key={t.label} className="rounded-xl border border-border bg-card/70 p-3">
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{t.label}</div>
              <div className="font-display text-grad mt-0.5 text-3xl">{t.value}</div>
              <div className="truncate text-xs text-muted-foreground">{t.sub}</div>
            </div>
          ))}
        </div>
        <div className="mt-4"><ShareButtons url={`${SITE}/preview/${gw}`} text={p.title} /></div>
      </div>

      {legacy ? (
        <article className="mt-6 space-y-6">
          {p.sections.map((s, i) => <section key={i}><h2 className="font-display text-xl">{s.heading}</h2><p className="mt-1.5 leading-relaxed">{s.body}</p></section>)}
        </article>
      ) : (
        <div className="mt-6 space-y-4">
          <Block k="captains" s={sec("captains")}>{f.captains?.length ? <CaptainBars rows={f.captains} /> : null}</Block>
          <Block k="transfers" s={sec("transfers")}>{f.best_by_position ? <PositionPicks by={f.best_by_position} /> : null}</Block>
          <Block k="differentials" s={sec("differentials")}>{f.differentials?.length ? <DiffMeters rows={f.differentials} /> : null}</Block>
          <Block k="fixtures" s={sec("fixtures")}><FixtureGrid f={f} /></Block>
          <Block k="injuries" s={sec("injuries")}><InjuryList rows={f.flagged_owned_players ?? []} /></Block>
        </div>
      )}

      <p className="mt-5 text-xs text-muted-foreground">
        Written by Claude from Point Taken&apos;s projections at <LocalTime at={p.created_at} weekday /> and checked: every number in the text
        matches the charts. Projections update every 2 hours, so the <Link href="/players" className="text-brand hover:underline">Players</Link> page may differ by the deadline. Injury news is from the official FPL data.
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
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
