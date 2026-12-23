import Link from "next/link";
import { playerHref } from "@/lib/player-slug";
import { Notes } from "@/components/notes";
import type { Crowd, CrowdRow, ScoreRow, Tip, TipPick } from "@/lib/follow";
import type { Influencer } from "@/lib/influencers";

// Follow the experts: the crowd tables (top 1,000 or the 20 experts), the experts' tips and the Scoreboard. Data: lib/follow.ts.

const sgn = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;
const pct = (n: number, of: number) => `${Math.round((100 * n) / Math.max(1, of))}%`;
const CHIP: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
const KIND: Record<string, { label: string; tone: string }> = {
  buy: { label: "Buy", tone: "border-emerald-500/40 text-emerald-300" },
  sell: { label: "Sell", tone: "border-rose-500/40 text-rose-300" },
  captain: { label: "Captain", tone: "border-amber-500/40 text-amber-300" },
  hold: { label: "Keep", tone: "border-border text-foreground" },
  avoid: { label: "Avoid", tone: "border-rose-500/30 text-rose-300/80" },
  consider: { label: "Considering", tone: "border-border text-muted-foreground" },
  chip: { label: "Chip", tone: "border-brand/50 text-brand" },
};

function Name({ p }: { p: { id: number; name: string; team: string } }) {
  return <><Link href={playerHref(p.id, p.name)} className="font-medium hover:text-brand">{p.name}</Link> <span className="text-xs text-muted-foreground">{p.team}</span></>;
}

function Verdict({ r }: { r: CrowdRow }) {
  if (r.mine) return <span className="text-xs text-muted-foreground">You own him</span>;
  if (!r.swap) return <span className="text-xs text-muted-foreground">–</span>;
  return (
    <span className="text-xs">
      <span className={`font-mono tabular-nums ${r.swap.gain > 0.5 ? "text-emerald-300" : r.swap.gain < -0.5 ? "text-rose-300" : "text-muted-foreground"}`}>{sgn(r.swap.gain)}</span>
      <span className="block text-muted-foreground">for {r.swap.out.name}{r.swap.cost > 0 ? ` · +£${r.swap.cost.toFixed(1)}m` : ""}</span>
    </span>
  );
}

/** What a crowd owns and captains, with our model's verdict on each player you don't have. */
export function CrowdView({ crowd, label, haveSquad }: { crowd: Crowd; label: string; haveSquad: boolean }) {
  const n = crowd.sample;
  const owned = crowd.rows.filter((r) => r.own > 0).sort((a, b) => b.own - a.own);
  const missing = owned.filter((r) => !r.mine).slice(0, 10);
  const yours = owned.filter((r) => r.mine);
  const template = owned.filter((r) => r.own / n >= 0.5);
  const caps = crowd.rows.filter((r) => r.cap > 0).sort((a, b) => b.cap - a.cap).slice(0, 5);
  const bought = crowd.rows.filter((r) => r.in > 0).sort((a, b) => b.in - a.in).slice(0, 6);
  const sold = crowd.rows.filter((r) => r.out > 0).sort((a, b) => b.out - a.out).slice(0, 6);
  const chips = Object.entries(crowd.chips).sort((a, b) => b[1] - a[1]);
  return (
    <div className="space-y-4">
      {haveSquad ? (
        <p className="rounded-xl border border-border bg-card p-3 text-sm">
          You own <b>{template.filter((r) => r.mine).length} of the {template.length}</b> players at least half of the {label} own, and {yours.length} of your 15 are owned by any of them.
        </p>
      ) : null}
      <section className="rounded-2xl border border-border bg-card p-4">
        <h3 className="font-display text-lg">Owned by the {label}, not by you</h3>
        <p className="text-xs text-muted-foreground">Our verdict: the best single swap for each, over the next 5 GWs (your best XI + captain). Crowd picks only help if they help your team.</p>
        <table className="mt-3 w-full text-sm">
          <thead><tr className="text-left text-[10px] uppercase tracking-wide text-muted-foreground"><th className="pb-1 font-medium">Player</th><th className="pb-1 pl-3 text-right font-medium">Own</th><th className="pb-1 pl-3 text-right font-medium">Capt</th><th className="pb-1 pl-3 text-right font-medium">Our verdict</th></tr></thead>
          <tbody>
            {missing.map((r) => (
              <tr key={r.id} className="border-t border-border/60 align-top">
                <td className="py-1.5"><Name p={r} /></td>
                <td className="whitespace-nowrap py-1.5 pl-3 text-right font-mono tabular-nums">{pct(r.own, n)}</td>
                <td className="whitespace-nowrap py-1.5 pl-3 text-right font-mono tabular-nums">{r.cap ? pct(r.cap, n) : "–"}</td>
                <td className="py-1.5 pl-3 text-right">{haveSquad ? <Verdict r={r} /> : "–"}</td>
              </tr>
            ))}
            {!missing.length ? <tr><td colSpan={4} className="py-2 text-sm text-muted-foreground">You own every player they commonly own.</td></tr> : null}
          </tbody>
        </table>
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-4">
          <h3 className="font-display text-lg">Captains</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {caps.map((r) => <li key={r.id} className="flex justify-between gap-2"><span className="min-w-0 truncate"><Name p={r} /></span><span className="font-mono tabular-nums">{pct(r.cap, n)}</span></li>)}
          </ul>
        </section>
        {chips.length ? (
          <section className="rounded-2xl border border-border bg-card p-4">
            <h3 className="font-display text-lg">Chips played in GW{crowd.gw}</h3>
            <ul className="mt-2 space-y-1 text-sm">
              {chips.map(([c, k]) => <li key={c} className="flex justify-between gap-2"><span>{CHIP[c] ?? c}</span><span className="font-mono tabular-nums">{pct(k, n)}</span></li>)}
            </ul>
          </section>
        ) : null}
        {bought.length ? (
          <section className="rounded-2xl border border-border bg-card p-4">
            <h3 className="font-display text-lg">Most bought for GW{crowd.gw}</h3>
            <ul className="mt-2 space-y-1 text-sm">
              {bought.map((r) => <li key={r.id} className="flex justify-between gap-2"><span className="min-w-0 truncate"><Name p={r} /></span><span className="font-mono tabular-nums text-emerald-300">{r.in}</span></li>)}
            </ul>
          </section>
        ) : null}
        {sold.length ? (
          <section className="rounded-2xl border border-border bg-card p-4">
            <h3 className="font-display text-lg">Most sold for GW{crowd.gw}</h3>
            <ul className="mt-2 space-y-1 text-sm">
              {sold.map((r) => <li key={r.id} className="flex justify-between gap-2"><span className="min-w-0 truncate"><Name p={r} /></span><span className="font-mono tabular-nums text-rose-300">{r.out}</span></li>)}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}

export function PickChip({ p }: { p: TipPick }) {
  const k = KIND[p.kind] ?? KIND.consider;
  const what = p.kind === "chip" ? CHIP[p.chip ?? ""] ?? p.chip : p.player;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${k.tone}`}>
      <span className="font-semibold">{k.label}</span>
      {p.player_id && p.player ? <Link href={playerHref(p.player_id, p.player)} className="hover:underline">{what}</Link> : <span>{what}</span>}
    </span>
  );
}

const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** One video: date, title (link), our one-line summary and the picks read from it. */
export function TipItem({ t, who }: { t: Tip; who?: string }) {
  const firm = t.picks.filter((p) => p.kind !== "consider");
  const maybe = t.picks.filter((p) => p.kind === "consider");
  return (
    <li className="border-t border-border/60 py-2.5 first:border-0">
      <p className="text-xs text-muted-foreground">{who ? <b className="text-foreground">{who}</b> : null}{who ? " · " : ""}{when(t.published_at)}{t.gw ? ` · for GW${t.gw}` : ""}</p>
      <a href={t.url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium hover:text-brand">{t.title}</a>
      {t.line ? <p className="text-xs text-muted-foreground">{t.line}</p> : null}
      {t.picks.length ? (
        <div className="mt-1.5 flex flex-wrap gap-1">{[...firm, ...maybe].map((p, i) => <PickChip key={i} p={p} />)}</div>
      ) : null}
    </li>
  );
}

/** This GW's picks summed over the experts' videos: how many experts said each thing (one count per expert). */
export function TipConsensus({ tips, gw, names }: { tips: Tip[]; gw: number | null; names: Map<number, string> }) {
  if (!gw) return null;
  const by = new Map<string, { p: TipPick; who: Set<number> }>();
  for (const t of tips.filter((x) => x.gw === gw)) for (const p of t.picks) {
    if (p.kind === "consider" || p.kind === "hold") continue;
    const key = `${p.kind}:${p.player_id ?? p.player ?? p.chip}`;
    const e = by.get(key) ?? { p, who: new Set<number>() };
    e.who.add(t.entry);
    by.set(key, e);
  }
  const top = [...by.values()].sort((a, b) => b.who.size - a.who.size).slice(0, 12);
  if (!top.length) return null;
  return (
    <div className="rounded-xl border border-brand/40 bg-brand-soft/60 p-3">
      <h3 className="text-sm font-semibold">What the experts are saying for GW{gw}</h3>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {top.map((e, i) => (
          <li key={i} title={[...e.who].map((w) => names.get(w) ?? w).join(", ")} className="flex items-center gap-1">
            <PickChip p={e.p} /><span className="text-[11px] text-muted-foreground">×{e.who.size}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11px] text-muted-foreground">From their videos this week; ×n = how many experts said it (hover for who). &quot;Considering&quot; picks are left out here.</p>
    </div>
  );
}

export function TipsFeed({ tips, experts }: { tips: Tip[]; experts: Influencer[] }) {
  const names = new Map(experts.map((e) => [e.entry, e.name]));
  const shown = tips.filter((t) => t.picks.length).slice(0, 15);
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="font-display text-lg">Latest from the experts</h2>
      {shown.length ? (
        <ul className="mt-2">{shown.map((t) => <TipItem key={t.url} t={t} who={names.get(t.entry)} />)}</ul>
      ) : <p className="mt-2 text-sm text-muted-foreground">No videos with clear picks yet. New ones are read twice a day.</p>}
      <Notes>
        Picks are read by Claude Haiku from each video&apos;s title and description on YouTube (twice a day), not from the video itself, so a pick said only out loud is missed. &quot;Considering&quot; = named as an option, not a decision. We keep the title, link and picks only. X-only experts have no feed; open their page for their actual moves.
      </Notes>
    </section>
  );
}

export function Scoreboard({ gws, rows }: { gws: number[]; rows: ScoreRow[] }) {
  if (!gws.length) return <p className="text-sm text-muted-foreground">No finished gameweeks yet.</p>;
  const tone: Record<ScoreRow["kind"], string> = { you: "bg-brand-soft/60", model: "bg-emerald-500/10", crowd: "bg-muted/40", expert: "" };
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="font-display text-lg">Scoreboard: last {gws.length} gameweeks</h2>
      <p className="text-xs text-muted-foreground">Actual points, net of hits, GW{gws[0]}–GW{gws.at(-1)}.</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead><tr className="text-left text-[10px] uppercase tracking-wide text-muted-foreground">
            <th className="pb-1.5 font-medium">#</th><th className="pb-1.5 font-medium">Who</th>
            <th className="pb-1.5 pl-3 text-right font-medium">Total</th>
            {gws.map((g) => <th key={g} className="pb-1.5 pl-3 text-right font-medium">GW{g}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key} className={`border-t border-border/60 ${tone[r.kind]}`}>
                <td className="py-1.5 pr-2 font-mono text-xs tabular-nums text-muted-foreground">{r.total != null ? i + 1 : "–"}</td>
                <td className="py-1.5">{r.entry ? <Link href={`/experts/${r.entry}`} className="hover:text-brand">{r.label}</Link> : <b>{r.label}</b>}</td>
                <td className="whitespace-nowrap py-1.5 pl-3 text-right font-mono font-semibold tabular-nums">{r.total ?? "–"}</td>
                {r.pts.map((v, k) => <td key={k} className="whitespace-nowrap py-1.5 pl-3 text-right font-mono tabular-nums text-muted-foreground">{v ?? "–"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Notes>
        Our Best XI is a reference, not a manager: a fresh £100m team picked by our model each week with no transfer limits (like a Free Hit every week), scored on actual points. The top-1,000 average is today&apos;s top 1,000 managers&apos; points in each GW. Experts and you: FPL history, points minus hits.
      </Notes>
    </section>
  );
}
