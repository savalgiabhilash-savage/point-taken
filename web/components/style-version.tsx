"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { toast } from "@/components/toast";

export type AltCard = { fpl_id: number; web_name: string; position: string; team_short: string; xp: number; haul: number; own: number; start: boolean };
export type StyleAlt = {
  gw: number; style_only: AltCard[]; balanced_only: AltCard[]; captain: string | null; balanced_captain: string | null;
  hauls: number; balanced_hauls: number; moves: number; hits: number;
};

const pct = (x: number) => `${Math.round(x * 100)}%`;

// The style's own squad next to the Balanced plan on screen (shown when the points-first rule falls back), with what it
// costs in expected points and what it buys: chance of a haul (10+) and lower ownership. "Use my style this week" keeps
// the style for the next deadline only (api/style-force) and re-plans; "Back to Balanced" undoes it.
export function StyleVersion({ label, alt, costGw, costPlan, forced, userId, lastComputedAt }: {
  label: string; alt?: StyleAlt | null; costGw: number; costPlan: number; forced: boolean; userId: string; lastComputedAt: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const poll = React.useRef<ReturnType<typeof setInterval> | null>(null);
  React.useEffect(() => () => { if (poll.current) clearInterval(poll.current); }, []);

  const choose = async (on: boolean) => {
    setBusy(true);
    const res = await fetch("/api/style-force", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ on }) });
    if (!res.ok) { toast("Couldn't save. Try again.", "error", "style"); setBusy(false); return; }
    toast(on ? `Re-planning with ${label} for this GW · ~2 min` : "Re-planning with Balanced · ~2 min", "loading", "style");
    const sb = createBrowserSupabase();
    const started = Date.now();
    poll.current = setInterval(async () => {
      const { data } = await sb.from("optimizer_runs").select("created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(1);
      const latest = data?.[0]?.created_at ?? null;
      if ((latest && latest !== lastComputedAt) || Date.now() - started > 240_000) {
        if (poll.current) clearInterval(poll.current);
        toast(latest !== lastComputedAt ? "New plan ready" : "Still running: reload in a moment", latest !== lastComputedAt ? "success" : "error", "style");
        router.refresh();
        setBusy(false);
      }
    }, 8_000);
  };

  if (forced) {
    return (
      <div className="mt-2 rounded-lg border border-brand/40 bg-brand-soft px-3 py-2 text-xs">
        <b>You chose {label} for this GW.</b> It costs {Math.max(0, costGw).toFixed(1)} expected pts this GW ({Math.max(0, costPlan).toFixed(1)} over
        the plan) vs Balanced, for more chance of a haul and fewer shared players.{" "}
        <button disabled={busy} onClick={() => choose(false)} className="font-semibold text-brand underline disabled:opacity-50">Back to Balanced</button>
      </div>
    );
  }
  if (!alt) return null;
  const row = (p: AltCard) => (
    <li key={p.fpl_id} className="flex justify-between gap-2 tabular-nums">
      <span>{p.web_name} <span className="text-muted-foreground">{p.team_short} {p.position}{p.start ? "" : " · bench"}</span></span>
      <span className="text-muted-foreground">{p.xp.toFixed(1)} xPts · haul {pct(p.haul)} · {p.own.toFixed(0)}% own</span>
    </li>
  );
  return (
    <div className="mt-2 rounded-lg border border-brand/40 bg-brand-soft px-3 py-2 text-xs text-foreground">
      <b>Why this is the same squad as Balanced:</b> your {label} style would have given up {Math.max(0, costGw).toFixed(1)} expected pts this GW
      ({Math.max(0, costPlan).toFixed(1)} over the plan), more than 0.5 a GW, so this plan goes by expected points alone.
      <div className="mt-2 font-semibold">The {label} version for GW{alt.gw}</div>
      {alt.style_only.length ? (
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
          <div><div className="text-muted-foreground">{label} picks</div><ul className="space-y-0.5">{alt.style_only.map(row)}</ul></div>
          <div><div className="text-muted-foreground">instead of (Balanced)</div><ul className="space-y-0.5">{alt.balanced_only.map(row)}</ul></div>
        </div>
      ) : <div className="mt-1 text-muted-foreground">Same 15 players; it differs in the XI or captain.</div>}
      <div className="mt-1.5">
        Expected hauls (10+) in the XI: <b>{alt.hauls.toFixed(2)}</b> vs {alt.balanced_hauls.toFixed(2)} · captain {alt.captain ?? "—"}
        {alt.balanced_captain && alt.balanced_captain !== alt.captain ? ` (Balanced: ${alt.balanced_captain})` : ""}
        {alt.hits ? ` · ${alt.moves} moves, −${alt.hits * 4} hit` : ""}
      </div>
      <button disabled={busy} onClick={() => choose(true)} className="mt-2 rounded-md border border-brand px-2.5 py-1 font-semibold text-brand disabled:opacity-50">
        {busy ? "Re-planning…" : `Use ${label} this week (−${Math.max(0, costGw).toFixed(1)} xPts)`}
      </button>
      <span className="ml-2 text-muted-foreground">Only for GW{alt.gw}; next week goes back to points first.</span>
    </div>
  );
}
