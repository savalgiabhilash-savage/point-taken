import Link from "next/link";
import { PlayerLink } from "@/components/player-link";
import type { MyReview, ReviewPlayer } from "@/lib/my-review";

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const tone = (n: number) => (n > 0 ? "text-emerald-300" : n < 0 ? "text-rose-300" : "text-muted-foreground");
const pts = (n: number) => `${n}\u00a0pt${Math.abs(n) === 1 ? "" : "s"}`;

function Names({ list, none }: { list: ReviewPlayer[]; none: string }) {
  if (!list.length) return <span className="text-muted-foreground">{none}</span>;
  return <>{list.map((p, i) => <span key={p.id}>{i ? ", " : ""}<PlayerLink id={p.id} name={p.name} className="hover:text-brand">{p.name}</PlayerLink> <span className="text-muted-foreground">{p.pts}</span></span>)}</>;
}

/** One decision: what you did, what the app said, and the points between them. */
function Row({ title, same, swing, you, app, why }: { title: string; same: boolean; swing: number | null; you: React.ReactNode; app: React.ReactNode; why?: React.ReactNode }) {
  return (
    <li className="px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">{title}</h3>
        {same ? <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">Same as the app</span>
          : swing == null ? null
          : <span className={`font-mono text-sm tabular-nums ${tone(swing)}`}>{signed(swing)} pts</span>}
      </div>
      <dl className="mt-1.5 grid grid-cols-[2.75rem_1fr] gap-x-2 gap-y-0.5 text-sm">
        <dt className="text-muted-foreground">You</dt><dd className="min-w-0">{you}</dd>
        {same ? null : <><dt className="text-muted-foreground">App</dt><dd className="min-w-0">{app}</dd></>}
      </dl>
      {why ? <p className="mt-1 text-sm text-muted-foreground">{why}</p> : null}
    </li>
  );
}

const PARTS = [
  { key: "players", label: "Different players" },
  { key: "captain", label: "Captain" },
  { key: "lineup", label: "Line-up and bench" },
  { key: "hits", label: "Hits" },
] as const;

export function ReviewBody({ all, r }: { all: MyReview[]; r: MyReview }) {
  const total = (f: (x: MyReview) => number) => all.reduce((a, x) => a + f(x), 0);
  const season = total((x) => x.diff);
  const split = PARTS.map((p) => ({ ...p, v: total((x) => x.parts[p.key]) }));
  const worst = [...split].sort((a, b) => a.v - b.v)[0], best = [...split].sort((a, b) => b.v - a.v)[0];
  const sameCap = r.captain.you.id === r.captain.app.id;
  const benched = r.lineup.filter((p) => !p.you), played = r.lineup.filter((p) => p.you);
  const at = all.indexOf(r), newer = all[at - 1], older = all[at + 1]; // newest first
  const step = "press flex h-9 items-center rounded-full border border-border px-3.5 text-muted-foreground hover:text-foreground";
  return (
    <>
      {older || newer ? (
        <nav aria-label="Gameweek" className="mt-4 flex items-center justify-between gap-3 text-sm">
          {older ? <Link href={`/review?gw=${older.gw}`} className={step}>← GW{older.gw}</Link> : <span />}
          {newer ? <Link href={`/review?gw=${newer.gw}`} className={step}>GW{newer.gw} →</Link> : <span />}
        </nav>
      ) : null}

      <section data-tour="review" className="mt-4 rounded-2xl border border-border bg-card p-4">
        <h2 className="font-display text-xl">
          {r.diff > 0 ? `Your choices won GW${r.gw} by ${pts(r.diff)}` : r.diff < 0 ? `The app's plan was ${pts(-r.diff)} better in GW${r.gw}` : `GW${r.gw}: level with the app`}
        </h2>
        <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
          {[["You", r.you], ["App's plan", r.app], ["FPL average", r.average ?? "–"]].map(([k, v], i) => (
            <div key={k} className={`rounded-xl border px-2 py-2.5 ${i === 0 ? "border-brand/50 bg-brand/10" : "border-border bg-background/40"}`}>
              <dd className="font-display text-3xl tabular-nums">{v}</dd>
              <dt className="text-xs text-muted-foreground">{k}</dt>
            </div>
          ))}
        </dl>
      </section>

      <section className="mt-5">
        <h2 className="font-display text-lg">Your decisions</h2>
        <ul className="mt-2 divide-y divide-border/60 rounded-2xl border border-border bg-card">
          <Row title="Transfers" same={r.moves.same && !r.parts.players} swing={r.parts.players}
            you={r.moves.you.in.length ? <>In: <Names list={r.moves.you.in} none="" /> · Out: <Names list={r.moves.you.out} none="" /></> : "No transfers"}
            app={r.moves.app.in.length ? <>In: <Names list={r.moves.app.in} none="" /> · Out: <Names list={r.moves.app.out} none="" /></> : "No transfers"}
            why={r.onlyYou.length ? <>Points counted from players only you had: <Names list={r.onlyYou} none="none" />. Only in the app&apos;s team: <Names list={r.onlyApp} none="none" />.</> : undefined} />
          <Row title="Captain" same={sameCap && !r.parts.captain} swing={r.parts.captain}
            you={<>{r.captain.you.name}, +{r.captain.youBonus} from the armband</>}
            app={<>{r.captain.app.name}, +{r.captain.appBonus} from the armband</>}
            why={r.chip.you === "Triple Captain" && r.chip.app !== "Triple Captain" ? "Your Triple Captain made the difference." : undefined} />
          <Row title="Line-up and bench" same={!r.lineup.length} swing={r.parts.lineup}
            you={r.lineup.length ? <>Counted: <Names list={played} none="no one extra" /></> : "The same players counted"}
            app={<>Counted: <Names list={benched} none="no one extra" /></>} />
          <Row title="Chip" same={r.chip.you === r.chip.app} swing={null} you={r.chip.you ?? "No chip"} app={r.chip.app ?? "No chip"} />
          {r.youHits || r.appHits ? (
            <Row title="Hits" same={r.youHits === r.appHits} swing={r.parts.hits} you={r.youHits ? `−${r.youHits}` : "None"} app={r.appHits ? `−${r.appHits}` : "None"} />
          ) : null}
        </ul>
      </section>

      <section className="mt-5">
        <h2 className="font-display text-lg">Your season so far</h2>
        <div className="mt-2 rounded-2xl border border-border bg-card p-4">
          <p className="text-sm">
            <b>{total((x) => x.you)}</b> points for you, <b>{total((x) => x.app)}</b> for the app&apos;s plans over {all.length} gameweek{all.length === 1 ? "" : "s"}
            {season ? <>: <b className={tone(season)}>{season > 0 ? `you're ${pts(season)} ahead` : `the app is ${pts(-season)} ahead`}</b></> : ": level"}.
          </p>
          {all.length >= 3 && (worst.v < 0 || best.v > 0) ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {best.v > 0 ? `You gained most from: ${best.label.toLowerCase()} (${signed(best.v)}). ` : ""}
              {worst.v < 0 ? `You lost most from: ${worst.label.toLowerCase()} (${signed(worst.v)}).` : ""}
            </p>
          ) : null}
          <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {split.map((p) => (
              <div key={p.key} className="rounded-xl border border-border bg-background/40 px-3 py-2">
                <dt className="text-xs text-muted-foreground">{p.label}</dt>
                <dd className={`font-mono text-lg tabular-nums ${tone(p.v)}`}>{signed(p.v)}</dd>
              </div>
            ))}
          </dl>
          <table className="mt-3 w-full text-sm">
            <thead><tr className="text-right text-xs text-muted-foreground"><th className="pb-1 text-left font-medium">Gameweek</th><th className="pb-1 font-medium">You</th><th className="pb-1 font-medium">App</th><th className="pb-1 font-medium">Difference</th></tr></thead>
            <tbody>
              {all.map((x) => (
                <tr key={x.gw} className={`border-t border-border/60 text-right tabular-nums ${x.gw === r.gw ? "bg-brand/10" : ""}`}>
                  <td className="py-2 text-left"><Link href={`/review?gw=${x.gw}`} className="hover:text-brand">GW{x.gw}</Link></td>
                  <td className="py-2 font-mono">{x.you}</td><td className="py-2 font-mono">{x.app}</td>
                  <td className={`py-2 font-mono ${tone(x.diff)}`}>{signed(x.diff)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
