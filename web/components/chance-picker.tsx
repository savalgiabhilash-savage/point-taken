"use client";

import * as React from "react";

// "What's his chance of k+ points?" for any k, from the simulated spread (worker outcomes.py p_ge:
// p_ge[k-1] = share of 2,000 simulated gameweeks with k or more points). Tap a bar or use the slider.
export function ChancePicker({ pGe, gw, name }: { pGe: number[]; gw: number; name: string }) {
  const max = Math.min(15, pGe.length);
  const [k, setK] = React.useState(Math.min(6, max));
  if (max < 2) return null;
  const at = (n: number) => pGe[n - 1] ?? 0;
  const pct = (x: number) => (x > 0 && x < 0.005 ? "<1%" : `${Math.round(x * 100)}%`);
  const ks = Array.from({ length: max }, (_, i) => i + 1);
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Chance {name} scores <span className="font-semibold text-foreground">{k}+ points</span> in GW{gw}
        </p>
        <p className="font-display text-4xl text-brand tabular-nums">{pct(at(k))}</p>
      </div>
      <div className="mt-4 flex h-24 items-end gap-1" role="group" aria-label="Chance of each score">
        {ks.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setK(n)}
            aria-label={`${n}+ points: ${pct(at(n))}`}
            aria-pressed={n === k}
            className="group flex h-full flex-1 flex-col justify-end"
          >
            <span
              className={`block w-full rounded-t transition-colors ${n === k ? "bg-brand" : n < k ? "bg-brand/25" : "bg-brand/50 group-hover:bg-brand/70"}`}
              style={{ height: `${Math.max(2, at(n) * 100)}%` }}
            />
            <span className={`mt-1 text-center text-[10px] tabular-nums ${n === k ? "text-foreground" : "text-muted-foreground"}`}>{n}</span>
          </button>
        ))}
      </div>
      <input
        type="range"
        min={1}
        max={max}
        value={k}
        onChange={(e) => setK(Number(e.target.value))}
        className="mt-3 w-full accent-[var(--brand)]"
        aria-label="Points threshold"
      />
      <p className="mt-2 text-xs text-muted-foreground">
        From 2,000 simulated gameweeks. As captain, {k}+ points becomes {2 * k}+. Tested on 89,550 past player-gameweeks.
      </p>
    </div>
  );
}
