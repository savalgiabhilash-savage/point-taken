"use client";

import * as React from "react";
import Link from "next/link";
import type { LeagueChoice } from "@/lib/rivals";

/** Tick the mini-leagues to win (goal "Beat my mini-league"). `value` = chosen league ids. */
export function LeaguePicker({ value, onChange, disabled }: { value: number[]; onChange: (ids: number[]) => void; disabled?: boolean }) {
  const [data, setData] = React.useState<{ connected: boolean; leagues: LeagueChoice[] } | null>(null);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    let on = true;
    fetch("/api/leagues")
      .then(async (r) => {
        const j = await r.json();
        if (!on) return;
        if (r.ok) setData(j); else setError(j.error ?? "Couldn't load your leagues.");
      })
      .catch(() => on && setError("Couldn't load your leagues."));
    return () => { on = false; };
  }, []);
  if (error) return <p className="text-xs text-amber-700 dark:text-amber-300">{error}</p>;
  if (!data) return <p className="text-xs text-muted-foreground">Loading your leagues…</p>;
  if (!data.connected) return <p className="text-xs text-muted-foreground"><Link href="/settings#team" className="text-brand hover:underline">Connect your FPL team</Link> to choose your leagues.</p>;
  if (!data.leagues.length) return <p className="text-xs text-muted-foreground">You&apos;re not in a private classic league of 50 managers or fewer.</p>;
  return (
    <div className="grid gap-1.5">
      {data.leagues.map((l) => {
        const on = value.includes(l.id);
        return (
          <label key={l.id} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm ${on ? "border-sky-400/60 bg-sky-500/10" : "border-border hover:border-sky-400/60"}`}>
            <input type="checkbox" checked={on} disabled={disabled} onChange={() => onChange(on ? value.filter((x) => x !== l.id) : [...value, l.id])} className="size-4 shrink-0 accent-sky-500" />
            <span className="min-w-0 flex-1 break-words">{l.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{l.rank ? `${l.rank} of ${l.members}` : `${l.members} managers`}</span>
          </label>
        );
      })}
    </div>
  );
}
