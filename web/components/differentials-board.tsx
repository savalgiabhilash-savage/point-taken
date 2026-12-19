"use client";

import { PlayerLink } from "@/components/player-link";
import * as React from "react";
import Link from "next/link";
import { Crown, Flame, PiggyBank, ShieldCheck, TriangleAlert } from "lucide-react";
import type { ComparePlayer } from "@/lib/compare";
import { FutCard } from "@/components/fut-card";
import { PlayerInfo } from "@/components/player-info";
import { fdrCls } from "@/components/form-bits";

// Scout → Differentials: the answer first (best pick overall, safest, most explosive, best value), then every pick as
// a player card with its verdict, fixtures and start chance. The full list of numbers sits under "All details".

export type Differential = {
  card: ComparePlayer;
  own: number; // % of managers
  pts: number; // projected points over the horizon
  rank: number; posCount: number; // rank at his position
  start: number; // chance to start next GW, 0–1
  starts: string | null; // "5/6" recent starts
  haul: number | null; // chance of 10+ next GW, 0–1
  value: number; // points per £m
  teamGoals: number | null;
  popular: { id: number; name: string; own: number; price: number; diff: number } | null; // most-owned at a similar price
  doubtful: boolean;
  news: string | null;
  bullets: string[];
};

const POS = ["All", "GK", "DEF", "MID", "FWD"] as const;
const SORTS = [
  { key: "pts", label: "Points", get: (d: Differential) => d.pts },
  { key: "popular", label: "Vs popular pick", get: (d: Differential) => d.popular?.diff ?? -99 },
  { key: "value", label: "Value", get: (d: Differential) => d.value },
  { key: "own", label: "Lowest owned", get: (d: Differential) => -d.own },
] as const;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const sgn = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;
const chip = (on: boolean) =>
  `shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${on ? "border-brand bg-brand-soft text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`;

export function DifferentialsBoard({ picks, horizon, nextGw }: { picks: Differential[]; horizon: number; nextGw: number | null }) {
  const [pos, setPos] = React.useState<(typeof POS)[number]>("All");
  const [sort, setSort] = React.useState<(typeof SORTS)[number]["key"]>("pts");
  if (!picks.length) return <p className="mt-6 text-sm text-muted-foreground">• No low-owned player currently projects well enough</p>;

  const get = SORTS.find((s) => s.key === sort)!.get;
  const shown = picks.filter((d) => pos === "All" || d.card.pos === pos).sort((a, b) => get(b) - get(a));
  const top = (f: (d: Differential) => number, from = picks) => from.reduce((a, b) => (f(b) > f(a) ? b : a));
  const fit = picks.filter((d) => !d.doubtful);
  const answers = [
    { icon: Crown, label: "Best overall", d: top((d) => d.pts), text: (d: Differential) => `${d.pts.toFixed(1)} pts in ${horizon} GWs` },
    { icon: Flame, label: `Most likely to haul${nextGw ? `, GW${nextGw}` : ""}`, d: top((d) => d.haul ?? 0), text: (d: Differential) => `${pct(d.haul ?? 0)} chance of 10+` },
    { icon: ShieldCheck, label: "Safest starter", d: top((d) => d.start + d.pts / 1000, fit.length ? fit : picks), text: (d: Differential) => `${pct(d.start)} to start` },
    { icon: PiggyBank, label: "Best value", d: top((d) => d.value), text: (d: Differential) => `${d.value.toFixed(1)} pts per £m` },
  ];

  return (
    <>
      <section className="mt-6 grid grid-cols-2 gap-2.5 lg:grid-cols-4" aria-label="Quick answers">
        {answers.map(({ icon: Icon, label, d, text }) => (
          <PlayerLink key={label} id={d.card.id} name={d.card.name} className="min-w-0 rounded-2xl border border-border bg-card p-3 text-left transition-colors hover:border-brand">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground"><Icon className="size-3.5 shrink-0 text-brand" />{label}</span>
            <span className="mt-1 block truncate font-display text-xl">{d.card.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{d.card.team} · {d.card.pos} · {d.own.toFixed(1)}% own</span>
            <span className="mt-1 block text-sm font-semibold">{text(d)}</span>
          </PlayerLink>
        ))}
      </section>

      <div className="mt-6 space-y-2">
        <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="Position">
          {POS.map((p) => <button key={p} type="button" aria-pressed={pos === p} onClick={() => setPos(p)} className={chip(pos === p)}>{p}</button>)}
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="Sort by">
          <span className="shrink-0 text-xs text-muted-foreground">Sort</span>
          {SORTS.map((s) => <button key={s.key} type="button" aria-pressed={sort === s.key} onClick={() => setSort(s.key)} className={chip(sort === s.key)}>{s.label}</button>)}
        </div>
      </div>

      {shown.length ? (
        <ul className="mt-3 grid gap-3 lg:grid-cols-2">{shown.map((d) => <Pick key={d.card.id} d={d} horizon={horizon} />)}</ul>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">• No low-owned {pos} currently projects well enough</p>
      )}
    </>
  );
}

function Pick({ d, horizon }: { d: Differential; horizon: number }) {
  const { card, popular } = d;
  return (
    <li className="rounded-2xl border border-border bg-card p-3 sm:p-4">
      <div className="flex gap-3 sm:gap-4">
        <PlayerLink id={card.id} name={card.name} className="w-[116px] shrink-0 transition-transform hover:-translate-y-1 sm:w-[140px]">
          <FutCard p={card} />
        </PlayerLink>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="rounded bg-violet-600 px-1.5 py-0.5 text-[11px] font-bold text-white">{d.own.toFixed(1)}% own</span>
            {d.doubtful ? <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-bold text-amber-300">doubtful</span> : null}
            <span className="ml-auto"><PlayerInfo playerId={card.id} name={card.name} why={d.bullets} /></span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-display text-3xl text-grad">{d.pts.toFixed(1)}</span>
            <span className="text-xs text-muted-foreground">pts in {horizon} GWs · #{d.rank} {card.pos}</span>
          </div>
          {popular ? (
            <p className="mt-1.5 text-sm leading-snug">
              <b className={popular.diff >= 0 ? "text-emerald-300" : "text-rose-300"}>{sgn(popular.diff)}</b>{" "}
              <span className="text-muted-foreground">vs popular <PlayerLink id={popular.id} name={popular.name} /> ({popular.own.toFixed(0)}% own)</span>
            </p>
          ) : null}
          <div className="mt-2">
            <div className="flex justify-between text-[11px] text-muted-foreground"><span>Chance to start</span><b className="text-foreground">{pct(d.start)}</b></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-border/60" aria-hidden><div className="h-full rounded-full bg-emerald-400" style={{ width: pct(d.start) }} /></div>
          </div>
        </div>
      </div>

      <div className="mt-3 grid auto-cols-fr grid-flow-col gap-1" aria-label="Fixtures">
        {card.fixtures.map((f, i) => (
          <span key={i} title={`GW${f.gw}${f.fdr != null ? ` · difficulty ${f.fdr.toFixed(1)}` : ""}`} className={`min-w-0 rounded-md py-1 text-center text-[11px] font-semibold leading-tight ${fdrCls(f.fdr)}`}>
            <span className="block text-[9px] font-medium opacity-70">GW{f.gw}</span>{f.opp}
          </span>
        ))}
      </div>

      {d.news || d.doubtful ? (
        <p className="mt-2.5 flex gap-1.5 text-xs text-muted-foreground">
          <TriangleAlert className={`mt-0.5 size-3.5 shrink-0 ${d.doubtful ? "text-amber-400" : ""}`} />
          <span className="line-clamp-2">{d.news ?? "Flagged as doubtful by FPL"}</span>
        </p>
      ) : null}

      <details className="group mt-2.5 border-t border-border pt-1">
        <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between text-xs font-semibold text-brand [&::-webkit-details-marker]:hidden">
          All details <span className="transition-transform group-open:rotate-180" aria-hidden>▾</span>
        </summary>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          {[
            ["Value", `${d.value.toFixed(2)} pts/£m`],
            ["Team goals", d.teamGoals != null ? `${d.teamGoals.toFixed(2)} a game` : "—"],
            ["Recent starts", d.starts ?? "—"],
            ["10+ next GW", d.haul != null ? pct(d.haul) : "—"],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg border border-border bg-background/50 px-2.5 py-1.5"><dt className="text-[11px] text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>
          ))}
        </dl>
        <ul className="mt-2 space-y-1 pb-1 text-sm text-muted-foreground">{d.bullets.map((b) => <li key={b}>• {b}</li>)}</ul>
        <Link href={`/compare?p=${card.id}`} className="inline-flex min-h-9 items-center text-xs font-semibold text-brand hover:underline">Compare {card.name} with others</Link>
      </details>
    </li>
  );
}
