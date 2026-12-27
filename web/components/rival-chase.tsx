"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/components/toast";
import type { AltCard, StyleAlt } from "@/components/style-version";

export type ChaseInfo = {
  entry: number; name: string; behind: number; gws_left: number; z: number; sigma: number;
  chance_before: number; chance_after: number; cost_gw: number; cost_plan: number;
  shared_before: number; shared_after: number; rival_captain: string | null; changed: boolean;
  alt?: StyleAlt & { style_only: (AltCard & { rival?: boolean })[]; balanced_only: (AltCard & { rival?: boolean })[] };
};

const pct = (x: number) => (x > 0 && x < 0.01 ? "<1%" : x < 1 && x > 0.99 ? ">99%" : `${Math.round(x * 100)}%`);

// Turns Chase a rival on or off (api/rival-chase), then the worker re-plans: ~2 min.
function useChase() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const go = async (body: { on: boolean; entry?: number; name?: string }) => {
    setBusy(true);
    const res = await fetch("/api/rival-chase", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) { toast("Couldn't save. Try again.", "error", "chase"); return false; }
    toast(body.on ? `Chasing ${body.name}: re-planning · ~2 min` : "Stopped chasing: re-planning · ~2 min", "success", "chase");
    router.refresh();
    return true;
  };
  return { busy, go };
}

/** Rivals → How to move up: chase the manager picked there. */
export function ChaseButton({ entry, name, chasing }: { entry: number; name: string; chasing: { entry: number; name: string | null } | null }) {
  const { busy, go } = useChase();
  const on = chasing?.entry === entry;
  return (
    <div className="mt-3 rounded-lg border border-border bg-background/50 p-3 text-sm">
      {on ? (
        <>
          <b>Your plan is chasing {name}.</b> <Link href="/optimizer" className="text-brand underline">See it on Transfers</Link> ·{" "}
          <button disabled={busy} onClick={() => go({ on: false })} className="font-semibold text-brand underline disabled:opacity-50">Stop chasing</button>
        </>
      ) : (
        <>
          <div className="text-muted-foreground">
            Plan to pass {name}, not just to score the most: when you trail, your plan leans to players they don&apos;t own; when you lead, it covers theirs.
            It can cost a little expected points, shown on Transfers with your chance to finish above them.
            {chasing ? ` Replaces your chase of ${chasing.name ?? "another manager"}.` : ""}
          </div>
          <button disabled={busy} onClick={() => go({ on: true, entry, name })} className="mt-2 rounded-md border border-brand px-2.5 py-1 font-semibold text-brand disabled:opacity-50">
            {busy ? "Saving…" : `Chase ${name} in my plan`}
          </button>
        </>
      )}
    </div>
  );
}

/** Transfers: what the chase changed, what it costs and what it buys. */
export function ChasePanel({ c }: { c: ChaseInfo }) {
  const { busy, go } = useChase();
  const lead = c.behind <= 0;
  const row = (p: AltCard & { rival?: boolean }) => (
    <li key={p.fpl_id} className="flex justify-between gap-2 tabular-nums">
      <span>{p.web_name} <span className="text-muted-foreground">{p.team_short} {p.position}{p.start ? "" : " · bench"}</span></span>
      <span className="text-muted-foreground">{p.xp.toFixed(1)} xPts · {p.rival ? "they own" : "they don't"}</span>
    </li>
  );
  return (
    <div className="mt-2 rounded-lg border border-brand/40 bg-brand-soft px-3 py-2 text-xs text-foreground">
      <b>Chasing {c.name}:</b> you {lead ? "lead" : "trail"} by {Math.abs(c.behind)} pts with {c.gws_left} GWs left.{" "}
      {c.changed ? (
        <>
          This plan {lead ? "covers their players" : "leans to players they don't own"} and costs {Math.max(0, c.cost_gw).toFixed(1)} expected pts this GW
          ({Math.max(0, c.cost_plan).toFixed(1)} over the plan). Chance to finish above them: <b>{pct(c.chance_after)}</b> (vs {pct(c.chance_before)} with the
          plain plan). Starters you share with them: {c.shared_after} (was {c.shared_before}).
        </>
      ) : (
        <>The race is {Math.abs(c.z) < 0.05 ? "too close for chasing to change anything" : "close enough that the plan stays the same"}; chance to finish above them {pct(c.chance_before)}.</>
      )}
      {c.alt && c.alt.style_only.length ? (
        <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
          <div><div className="text-muted-foreground">Chase picks</div><ul className="space-y-0.5">{c.alt.style_only.map(row)}</ul></div>
          <div><div className="text-muted-foreground">instead of</div><ul className="space-y-0.5">{c.alt.balanced_only.map(row)}</ul></div>
        </div>
      ) : null}
      {c.alt && c.alt.captain !== c.alt.balanced_captain ? <div className="mt-1">Captain {c.alt.captain ?? "—"} (plain plan: {c.alt.balanced_captain ?? "—"}; theirs likely {c.rival_captain ?? "—"})</div> : null}
      <div className="mt-1 text-muted-foreground">Assumes you both score the same from here on average; their squad is from the last deadline.</div>
      <button disabled={busy} onClick={() => go({ on: false })} className="mt-1.5 font-semibold text-brand underline disabled:opacity-50">Stop chasing</button>
    </div>
  );
}
