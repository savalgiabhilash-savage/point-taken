import { Notes } from "@/components/notes";
import { PlayerLink } from "@/components/player-link";
import Link from "next/link";
import { NavSelect } from "@/components/nav-select";
import { ArrowRight, Crown, Repeat2, Shield, Swords, TrendingUp } from "lucide-react";
import type { Route, RoutePlayer } from "@/lib/rival-route";
import type { RivalRow } from "@/lib/rivals";
import { playerHref } from "@/lib/player-slug";
import { ChaseButton } from "@/components/rival-chase";

// Rivals → "How to move up" (lib/rival-route.ts): the gap, what to do this week, then the two squads' differences.

const pct = (v: number) => (v > 0 && v < 0.01 ? "<1%" : v < 1 && v > 0.99 ? ">99%" : `${Math.round(v * 100)}%`);
const sgn = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;
const own = (k: number, n: number) => (k === 0 ? "No rival has him" : `${k} of ${n} rivals ${k === 1 ? "has" : "have"} him`);

function Step({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3 border-t border-border py-3 first:border-0">
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">{icon}</span>
      <div className="min-w-0 flex-1 text-sm">
        <h3 className="font-semibold">{title}</h3>
        <div className="mt-0.5 space-y-1.5 text-muted-foreground">{children}</div>
      </div>
    </li>
  );
}

function Diff({ title, list, tone }: { title: string; list: RoutePlayer[]; tone: string }) {
  return (
    <div className="min-w-0">
      <h4 className="text-xs font-semibold">{title}</h4>
      <ul className="mt-1.5 space-y-1">
        {list.map((p) => (
          <li key={p.id} className="flex items-baseline justify-between gap-2 text-sm">
            <Link href={playerHref(p.id, p.name)} className="min-w-0 truncate hover:text-brand">{p.name} <span className="text-xs text-muted-foreground">{p.team}</span></Link>
            <span className={`shrink-0 font-mono tabular-nums ${tone}`}>{p.xp5.toFixed(1)}</span>
          </li>
        ))}
        {!list.length ? <li className="text-sm text-muted-foreground">None</li> : null}
      </ul>
    </div>
  );
}

export function RivalRoute({ r, rows, leagueId, nextGw, gwsLeft, chasing }: { r: Route; rows: RivalRow[]; leagueId: number; nextGw: number; gwsLeft: number; chasing: { entry: number; name: string | null } | null }) {
  const name = r.target.team;
  const gap = Math.abs(r.target.gap);
  const next = r.meNext - r.themNext;
  const c = r.captain;
  const others = rows.filter((x) => !x.me);
  return (
    <section id="route" className="mt-6 scroll-mt-32 rounded-2xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-2xl">{r.ahead ? "How to stay ahead" : "How to move up"}</h2>
        <span className="text-xs text-muted-foreground">Pick any manager in the league</span>
      </div>
      <div className="mt-2">
        <NavSelect label={r.ahead ? "Manager to stay above" : "Manager to pass"} value={`/leagues?l=${leagueId}&t=${r.target.entry}`} options={others.map((x) => ({ href: `/leagues?l=${leagueId}&t=${x.entry}`, label: `${x.rank}. ${x.team}` }))} />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {[
          [r.ahead ? "You lead by" : "You trail by", `${gap} pts`, gwsLeft && !r.ahead ? `${r.perGw.toFixed(1)} a week to catch` : `${gwsLeft} GWs left`],
          [r.ahead ? "Stay above" : "Pass them", pct(r.beat), `${pct(r.beatPlus1)} with +1 pt a week`],
          [`GW${nextGw}`, sgn(next), `you ${r.meNext.toFixed(0)}, them ${r.themNext.toFixed(0)}`],
        ].map(([l, v, s], i) => (
          <div key={l} className="min-w-0 rounded-lg border border-border bg-background/50 p-2.5">
            <div className="truncate text-[11px] text-muted-foreground">{l}</div>
            <div className={`font-display text-xl sm:text-2xl ${i === 2 ? (next >= 0 ? "text-emerald-300" : "text-rose-300") : ""}`}>{v}</div>
            <div className="text-[11px] leading-tight text-muted-foreground">{s}</div>
          </div>
        ))}
      </div>

      <ChaseButton entry={r.target.entry} name={name} chasing={chasing} />

      <ol className="mt-3">
        {c ? (
          <Step icon={<Crown className="size-4" />} title={`Captain ${c.mine.name} (${c.mine.xp1.toFixed(1)} pts)`}>
            <p>
              {c.same ? `${c.same} of ${r.rivals} rivals are likely to captain ${c.mine.name} too, so the armband gains nothing on them.` : `No rival is likely to captain ${c.mine.name}: a good week gains on everyone.`}
              {c.targetLikely.id !== c.mine.id ? ` ${name} will probably go for ${c.targetLikely.name} (${c.targetLikely.xp1.toFixed(1)}).` : ""}
            </p>
            {c.alt ? (
              <p>
                {c.alt.cost <= 0.5
                  ? `${r.ahead ? "No need to risk it, but" : "Cheap way to be different:"} ${c.alt.name} projects only ${c.alt.cost.toFixed(1)} less, and ${c.alt.same || "no"} rival${c.alt.same === 1 ? " is" : "s are"} likely to captain him.`
                  : `Being different isn't worth it: the next best, ${c.alt.name}, projects ${c.alt.cost.toFixed(1)} less.`}
              </p>
            ) : null}
          </Step>
        ) : null}
        {r.moves.length ? (
          <Step icon={<Repeat2 className="size-4" />} title="Your planned transfers">
            {r.moves.map((m) => (
              <p key={`${m.gw}${m.in}`}>
                <span className="text-foreground">GW{m.gw}: {m.out} <ArrowRight className="inline size-3" /> {m.in}</span>
                <br />
                {own(m.owners, r.rivals)}{m.targetHas ? `, ${name} included: it closes a gap they have on you` : `; ${name} doesn't, so his points gain on them`}.
              </p>
            ))}
            <p><Link href="/optimizer" className="text-brand hover:underline">See the full plan</Link></p>
          </Step>
        ) : null}
        <Step icon={r.ahead ? <Shield className="size-4" /> : <TrendingUp className="size-4" />} title={r.ahead ? "Extra swaps that protect your lead" : "Extra swaps that gain ground"}>
          {r.ideas.length ? (
            <>
              {r.ideas.map((x) => (
                <p key={x.in.id}>
                  <span className="text-foreground"><PlayerLink id={x.out.id} name={x.out.name} /> <ArrowRight className="inline size-3" /> <PlayerLink id={x.in.id} name={x.in.name} /></span>{" "}
                  <b className="text-emerald-300">{sgn(x.gain)}</b> over GW{r.ideasFrom}–{r.ideasFrom + r.ideasGws - 1}
                  <br />{own(x.owners, r.rivals)}{x.targetHas ? `, ${name} included` : ""}.
                </p>
              ))}
              <Notes label="How these are picked" className="">Each is one swap on its own, instead of a planned move. {r.ahead ? "Picked because most rivals have him, so he can't hurt you." : "Picked because few rivals have him."} Only swaps that add projected points are listed.</Notes>
            </>
          ) : <p>None right now: no {r.ahead ? "widely owned" : "low-owned"} player you can afford adds points beyond your plan.</p>}
        </Step>
        <Step icon={<Swords className="size-4" />} title="Chips left this half">
          <p>You: {r.myChips.join(", ") || "none"} · {name}: {r.theirChips.join(", ") || "none"}.{" "}
            {r.theirChips.length > r.myChips.length ? "They have more to come, so a small lead over them isn't safe." : r.myChips.length > r.theirChips.length ? `You have more to come: your best chance to ${r.ahead ? "pull away" : "catch up"}.` : "Even."}
            {" "}<Link href="/chips" className="text-brand hover:underline">When to play yours</Link>
          </p>
        </Step>
      </ol>

      <div className="mt-1 grid grid-cols-2 gap-4 border-t border-border pt-3">
        <Diff title="Only you have" list={r.yours} tone="text-emerald-300" />
        <Diff title={`Only ${name} has`} list={r.theirs} tone="text-rose-300" />
      </div>
      <Notes>
        You share {r.shared} of 15 players; only the others move the gap. Points are projected over the next 5 GWs. {name}&apos;s squad is from the last deadline; they can still make transfers.
      </Notes>
    </section>
  );
}
