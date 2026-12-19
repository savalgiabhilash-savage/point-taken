"use client";

import * as React from "react";
import type { CeilingPlayer } from "@/lib/ceiling";
import { fdrCls } from "@/components/form-bits";
import { PlayerInfo } from "@/components/player-info";
import { PlayerLink } from "@/components/player-link";

const POS = ["All", "GK", "DEF", "MID", "FWD"] as const;
const SPANS = [3, 5, 7, 8];
const PAGE = 20;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const chip = (on: boolean) =>
  `press rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${on ? "border-brand bg-brand-soft text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`;

/** Players ranked by ceiling for one gameweek or the next 3, 5, 7 or 8. */
export function CeilingBoard({ players, gws }: { players: CeilingPlayer[]; gws: number[] }) {
  const [view, setView] = React.useState(`g${gws[0]}`);
  const [pos, setPos] = React.useState<(typeof POS)[number]>("All");
  const [n, setN] = React.useState(PAGE);
  if (!players.length) return <p className="mt-6 text-sm text-muted-foreground">No projections yet. They return with the next update.</p>;

  const one = view.startsWith("g");
  const gw = one ? Number(view.slice(1)) : gws[0];
  const covered = one ? [gw] : gws.slice(0, Number(view.slice(1)));
  const list = players.filter((p) => pos === "All" || p.pos === pos).sort((a, b) => b.scores[view].ceil - a.scores[view].ceil);
  const top = Math.max(1, list[0]?.scores[view].ceil ?? 1);

  return (
    <>
      <div className="mt-5 space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Period">
          <select
            aria-label="One gameweek"
            value={one ? view : ""}
            onChange={(e) => { setView(e.target.value); setN(PAGE); }}
            className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold outline-none ${one ? "border-brand bg-brand-soft text-foreground" : "border-border bg-card text-muted-foreground"}`}
          >
            {one ? null : <option value="" disabled>One GW</option>}
            {gws.map((g) => <option key={g} value={`g${g}`}>GW{g}</option>)}
          </select>
          {SPANS.filter((s) => s <= gws.length).map((s) => (
            <button key={s} type="button" aria-pressed={view === `n${s}`} onClick={() => { setView(`n${s}`); setN(PAGE); }} className={chip(view === `n${s}`)}>Next {s}</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Position">
          {POS.map((p) => <button key={p} type="button" aria-pressed={pos === p} onClick={() => { setPos(p); setN(PAGE); }} className={chip(pos === p)}>{p}</button>)}
        </div>
      </div>

      <p className="mt-4 text-xs text-muted-foreground">
        Ceiling: points he has at least a 1 in 10 chance of reaching {one ? `in GW${gw}` : `over GW${covered[0]}–${covered[covered.length - 1]}`}
      </p>
      <ol className="mt-2 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {list.slice(0, n).map((p, i) => {
          const s = p.scores[view];
          const fx = p.fixtures.filter((f) => covered.includes(f.gw));
          return (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
              <span className="w-5 shrink-0 text-right text-sm tabular-nums text-muted-foreground">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-1.5">
                  <PlayerLink id={p.id} name={p.name} className="font-semibold hover:text-brand" />
                  <span className="text-xs text-muted-foreground">{p.team} · {p.pos} · £{p.price.toFixed(1)}m · {p.own.toFixed(0)}% own</span>
                  {p.status !== "a" ? <span className="rounded bg-amber-500/20 px-1.5 text-[11px] font-bold text-amber-300">flagged</span> : null}
                </div>
                <div className="mt-1 flex flex-wrap gap-1" aria-label="Fixtures">
                  {fx.length ? fx.map((f, k) => <span key={k} title={`GW${f.gw}`} className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${fdrCls(f.fdr)}`}>{f.opp}</span>) : <span className="text-xs text-muted-foreground">No game</span>}
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-border/60" aria-hidden><div className="h-full rounded-full bg-grad" style={{ width: pct(s.ceil / top) }} /></div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Expected <b className="text-foreground">{s.xp.toFixed(1)}</b> · {pct(s.haul)} chance of {one ? "10+" : "a 10+ week"}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-display text-3xl leading-none tabular-nums">{Math.floor(s.ceil)}</div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">ceiling</div>
              </div>
              <PlayerInfo playerId={p.id} name={p.name} />
            </li>
          );
        })}
      </ol>
      {list.length > n ? <button type="button" onClick={() => setN(n + PAGE)} className="press mt-3 rounded-md border border-border px-4 py-2 text-sm font-semibold">Show more</button> : null}
    </>
  );
}
