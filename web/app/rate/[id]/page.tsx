import { PlayerLink } from "@/components/player-link";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Crown } from "lucide-react";
import { rateTeam, type Rating, type RatedPlayer } from "@/lib/rate";
import { loadMoveWhy, type MoveWhy } from "@/lib/rate-why";
import { ShareButtons } from "@/components/share-buttons";
import { APP_SITE as SITE } from "@/lib/hosts"; // pages of the app host (lib/hosts.ts)

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const title = `FPL team rating #${id}`;
  return {
    title,
    description: "This FPL team's score out of 100 from projected points, its weakest spots and best transfers. Rate yours free at Point Taken.",
    robots: { index: false }, // one page per team: shared, not searched
    openGraph: { title: `${title} · Point Taken`, url: `/rate/${id}` },
    twitter: { card: "summary_large_image" },
  };
}

function Ring({ score }: { score: number }) {
  const r = 52, c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 120 120" className="size-40" aria-label={`Score ${score} out of 100`}>
      <defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#22d3ee" /><stop offset="1" stopColor="#3b82f6" /></linearGradient></defs>
      <circle cx="60" cy="60" r={r} fill="none" stroke="currentColor" strokeOpacity=".12" strokeWidth="10" />
      <circle cx="60" cy="60" r={r} fill="none" stroke="url(#rg)" strokeWidth="10" strokeLinecap="round"
        strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 60 60)" className="lp-ring" />
      <text x="60" y="66" textAnchor="middle" className="fill-foreground font-display" fontSize="34">{score}</text>
      <text x="60" y="84" textAnchor="middle" className="fill-muted-foreground" fontSize="9">out of 100</text>
    </svg>
  );
}

function Row({ p, cap }: { p: RatedPlayer; cap?: boolean }) {
  return (
    <div className="flex items-center gap-2 rounded-md border border-border bg-background/50 px-3 py-2 text-sm">
      <span className="w-9 rounded bg-muted px-1 py-0.5 text-center text-[10px] font-semibold">{p.pos}</span>
      <span className="flex-1 truncate"><PlayerLink id={p.id} name={p.name} /> <span className="text-muted-foreground">· {p.team}</span></span>
      {cap ? <Crown className="size-3.5 text-brand" aria-label="Captain" /> : null}
      <span className="font-mono text-xs text-muted-foreground">£{p.price.toFixed(1)}m</span>
      <span className="w-10 text-right font-mono">{p.xp5.toFixed(1)}</span>
    </div>
  );
}

function Reasons({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div>
      <h3 className="text-xs font-semibold text-foreground">{title}</h3>
      <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-muted-foreground">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
    </div>
  );
}

/** The full reasoning behind one suggested move. */
function Why({ w, out, inn }: { w: MoveWhy; out: string; inn: string }) {
  return (
    <div className="mt-3 space-y-3 border-t border-border pt-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Reasons title={`Why ${out} is a weak spot`} lines={w.weak} />
        <Reasons title={`Why ${inn}`} lines={w.better} />
        <Reasons title="What you gain" lines={w.gain} />
        <Reasons title="What could go wrong" lines={w.risks} />
      </div>
      <table className="w-full text-xs">
        <thead className="text-left text-muted-foreground"><tr>
          <th className="py-1 font-medium">GW</th><th className="py-1 font-medium">{out}</th><th className="py-1 font-medium">{inn}</th><th className="py-1 text-right font-medium">Difference</th>
        </tr></thead>
        <tbody>{w.weeks.map((g) => (
          <tr key={g.gw} className="border-t border-border/60">
            <td className="py-1 font-mono">{g.gw}</td>
            <td className="py-1">{g.out} <b className="font-mono font-medium">{g.outXp.toFixed(1)}</b></td>
            <td className="py-1">{g.in} <b className="font-mono font-medium">{g.inXp.toFixed(1)}</b></td>
            <td className="py-1 text-right font-mono">{g.inXp >= g.outXp ? "+" : "−"}{Math.abs(g.inXp - g.outXp).toFixed(1)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export default async function RateResult({ params }: Props) {
  const { id } = await params;
  const entry = Number(id);
  let r: Rating | null = null;
  let err = "";
  if (!Number.isInteger(entry) || entry <= 0) err = "That isn't a valid FPL team ID.";
  else {
    try { r = await rateTeam(entry); } catch (e) { err = e instanceof Error ? e.message : "Couldn't rate this team."; }
  }
  if (!r) {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6">
        <h1 className="font-display text-3xl">Rate my team</h1>
        <p className="mt-4 text-muted-foreground">{err}</p>
        <Link href="/rate" className="mt-4 inline-block text-brand hover:underline">Try another team ID</Link>
      </main>
    );
  }
  const why = await loadMoveWhy(r.upgrades, r.bank).catch(() => new Map<number, MoveWhy>()); // the moves still show without it
  const url = `${SITE}/rate/${r.entry}`;
  const text = `My FPL team scores ${r.score}/100 (${r.tier}) on Point Taken. Rate yours:`;
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6 sm:py-8">
      <div className="lp-glass lp-border flex flex-col items-center gap-6 p-6 text-center sm:flex-row sm:text-left">
        <Ring score={r.score} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-widest text-brand">Rate my team · after GW{r.gw}</p>
          <h1 className="font-display mt-1 truncate text-3xl sm:text-4xl">{r.teamName}</h1>
          <p className="mt-1 text-lg"><b className="text-grad">{r.tier}</b></p>
          <p className="mt-2 text-sm text-muted-foreground">
            Best XI + captain: <b className="text-foreground">{r.yours.toFixed(1)}</b> projected points over the next {r.horizon} GWs,
            vs <b className="text-foreground">{r.best.toFixed(1)}</b> for the best XI your budget could buy.
          </p>
          <div className="mt-4"><ShareButtons url={url} text={text} /></div>
        </div>
      </div>

      <section className="mt-8">
        <h2 className="font-display text-2xl">Your 3 weakest spots</h2>
        {r.upgrades.length ? (
          <div className="mt-3 space-y-2">
            {r.upgrades.map((u) => (
              <div key={u.out.id} className="rounded-lg border border-border bg-card p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">{u.out.pos}</span>
                <span className="font-medium"><PlayerLink id={u.out.id} name={u.out.name} /></span>
                <span className="font-mono text-xs text-muted-foreground">{u.out.xp5.toFixed(1)}</span>
                <ArrowRight className="size-3.5 text-muted-foreground" />
                <span className="font-medium"><PlayerLink id={u.in.id} name={u.in.name} /></span>
                <span className="text-muted-foreground">· {u.in.team} · £{u.in.price.toFixed(1)}m</span>
                <span className="font-mono text-xs text-muted-foreground">{u.in.xp5.toFixed(1)}</span>
                <span className="ml-auto font-display text-xl text-grad">+{u.gain.toFixed(1)}</span>
              </div>
              {why.get(u.out.id) ? <Why w={why.get(u.out.id)!} out={u.out.name} inn={u.in.name} /> : null}
              </div>
            ))}
            <p className="text-xs text-muted-foreground">Each is one transfer on its own, within your bank (£{r.bank.toFixed(1)}m) and the 3-per-club rule. Points are projected over the next {r.horizon} GWs.</p>
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No single transfer adds more than half a point. Nice squad.</p>
        )}
      </section>

      <section className="mt-8 grid gap-6 md:grid-cols-[1.4fr_1fr]">
        <div>
          <h2 className="font-display text-2xl">Best XI</h2>
          <div className="mt-3 space-y-1.5">{r.xi.map((p) => <Row key={p.id} p={p} cap={p.id === r!.captain?.id} />)}</div>
        </div>
        <div>
          <h2 className="font-display text-2xl">Bench</h2>
          <div className="mt-3 space-y-1.5">{r.bench.map((p) => <Row key={p.id} p={p} />)}</div>
        </div>
      </section>

      <div className="lp-glass mt-8 flex flex-col items-center gap-3 p-6 text-center">
        <p className="font-display text-2xl">Want the full plan?</p>
        <p className="max-w-md text-sm text-muted-foreground">Point Taken plans your transfers, captain and chips week by week, with why each move helps. Free.</p>
        <div className="flex gap-2">
          <Link href="/login" className="press bg-grad glow rounded-md px-5 py-2.5 text-sm font-semibold">Start free</Link>
          <Link href="/rate" className="rounded-md border border-border px-5 py-2.5 text-sm">Rate another team</Link>
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-muted-foreground">
        Scored from this squad as of GW{r.gw}{" "}(transfers made since then show after the next deadline). Current prices are used; FPL&apos;s selling prices can be slightly lower.
      </p>
    </main>
  );
}
