"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/components/toast";
import { TeamFinder } from "@/components/team-finder";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { playerHref } from "@/lib/player-slug";
import type { GapMove, GapPlayer, InfluencerRow } from "@/lib/follow";
import { bestXi } from "@/lib/xi";
import type { Plan } from "@/lib/planner";

// Follow the experts (app/experts/page.tsx): follow / unfollow, add by team name, ID or link, and the gap check's "Plan these".

async function send(method: "POST" | "DELETE", entry: number) {
  const res = await fetch("/api/follows", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entry }) });
  const j = (await res.json().catch(() => ({}))) as { error?: string; manager?: string };
  return { ok: res.ok, ...j };
}

export function FollowButton({ entry, following, name }: { entry: number; following: boolean; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const go = async () => {
    setBusy(true);
    const r = await send(following ? "DELETE" : "POST", entry);
    setBusy(false);
    if (!r.ok) return toast(r.error ?? "Couldn't save.", "error");
    toast(following ? `Unfollowed ${name}` : `Following ${name}`);
    router.refresh();
  };
  return (
    <button type="button" onClick={go} disabled={busy} aria-pressed={following}
      className={`min-h-9 shrink-0 rounded-md border px-3 text-xs font-medium disabled:opacity-60 ${following ? "border-border hover:bg-muted" : "border-brand bg-brand-soft hover:bg-brand/20"}`}>
      {busy ? "…" : following ? "Unfollow" : "Follow"}
    </button>
  );
}

export function AddTeam() {
  const router = useRouter();
  const [entry, setEntry] = React.useState<number | null>(null);
  const [key, setKey] = React.useState(0); // remount the box to clear it after a follow
  const [busy, setBusy] = React.useState(false);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entry) return toast("Pick the team from the list, or enter its team ID or FPL link.", "error");
    setBusy(true);
    const r = await send("POST", entry);
    setBusy(false);
    if (!r.ok) return toast(r.error ?? "Couldn't follow.", "error");
    toast(`Following ${r.manager ?? `team ${entry}`}`);
    setKey((k) => k + 1);
    router.refresh();
  };
  return (
    <form onSubmit={add} className="flex w-full max-w-md items-start gap-2">
      <TeamFinder key={key} placeholder="Team name, manager or ID" onResolve={setEntry} className="flex-1"
        inputClassName="h-9 w-full min-w-0 rounded-md border border-border bg-background pl-9 pr-3 text-sm outline-none focus:border-brand/60" />
      <button type="submit" disabled={busy || !entry} className="press h-9 rounded-md border border-brand bg-brand-soft px-3 text-xs font-semibold disabled:opacity-60">
        {busy ? "Checking…" : "Follow"}
      </button>
    </form>
  );
}

const sgn = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;
const money = (v: number) => `${v >= 0 ? "" : "−"}£${Math.abs(v).toFixed(1)}m`;

/** Each difference with its gain and cost; tick moves, see hits and money, send them to the Planner. */
export function GapCheck({ moves, allGain, ft, bank, nextGw, userId, manager, mine }: {
  moves: GapMove[]; allGain: number; ft: number; bank: number; nextGw: number | null; userId: string; manager: string; mine: GapPlayer[];
}) {
  const router = useRouter();
  // Pre-ticked: moves worth it on their own, free ones first (a free move worth > 0.5, a paid one worth > 4).
  const [picked, setPicked] = React.useState<number[]>(() => {
    const out: number[] = [];
    moves.forEach((m, i) => { if (m.gain > (out.length < ft ? 0.5 : 4)) out.push(i); });
    return out;
  });
  const [busy, setBusy] = React.useState(false);
  const chosen = picked.map((i) => moves[i]);
  const hits = Math.max(0, chosen.length - ft) * 4;
  // Priced together, not summed: each move's own gain can claim the same captain bonus.
  const swapped = mine.map((p) => chosen.find((m) => m.out.id === p.id)?.in ?? p);
  const gain = chosen.length ? Math.round((bestXi(swapped).total - bestXi(mine).total) * 10) / 10 : 0;
  const cost = chosen.reduce((s, m) => s + m.cost, 0);
  const allHits = Math.max(0, moves.length - ft) * 4;
  const toggle = (i: number) => setPicked((p) => (p.includes(i) ? p.filter((k) => k !== i) : [...p, i].sort((a, b) => a - b)));

  const plan = async () => {
    if (!nextGw || !chosen.length) return;
    setBusy(true);
    const sb = createBrowserSupabase();
    const { data } = await sb.from("planner").select("plan").eq("user_id", userId).maybeSingle();
    const prev = (data?.plan as Plan | undefined) ?? { base: nextGw, weeks: {} };
    const week = prev.weeks[String(nextGw)] ?? { moves: [] };
    const touched = new Set(chosen.flatMap((m) => [m.out.id, m.in.id]));
    const next: Plan = {
      base: prev.base ?? nextGw,
      weeks: { ...prev.weeks, [String(nextGw)]: { ...week, moves: [...week.moves.filter((m) => !touched.has(m.out) && !touched.has(m.in)), ...chosen.map((m) => ({ out: m.out.id, in: m.in.id }))] } },
    };
    const { error } = await sb.from("planner").upsert({ user_id: userId, plan: next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    setBusy(false);
    if (error) return toast("Couldn't save to the Planner.", "error");
    toast(`${chosen.length} move${chosen.length === 1 ? "" : "s"} added to GW${nextGw} in the Planner`);
    router.push("/optimizer?view=planner");
  };

  if (!moves.length) return <p className="text-sm text-muted-foreground">You own the same 15 players.</p>;
  return (
    <div>
      <p className="text-xs text-muted-foreground">
        Copying all {moves.length} move{moves.length === 1 ? "" : "s"}: {sgn(allGain)} over 5 GWs{allHits ? `, ${sgn(allGain - allHits)} after ${allHits / 4} hit${allHits === 4 ? "" : "s"} (−${allHits})` : ""}.
        {" "}{allGain - allHits > 0 ? `Our model rates ${manager}'s squad higher than yours.` : `Our model rates your squad${allHits ? " (after hits)" : ""} at least as highly.`}
      </p>
      <ul className="mt-2 divide-y divide-border/60">
        {moves.map((m, i) => {
          const on = picked.includes(i);
          const paid = on && picked.indexOf(i) >= ft;
          return (
            <li key={`${m.out.id}-${m.in.id}`} className="flex items-center gap-3 py-2 text-sm">
              <input type="checkbox" checked={on} onChange={() => toggle(i)} aria-label={`${m.out.name} out, ${m.in.name} in`} className="size-4 shrink-0 accent-[var(--brand)]" />
              <div className="min-w-0 flex-1">
                <span className="text-muted-foreground"><Link href={playerHref(m.out.id, m.out.name)} className="hover:text-brand">{m.out.name}</Link></span>
                <span className="px-1.5 text-muted-foreground">→</span>
                <Link href={playerHref(m.in.id, m.in.name)} className="font-medium hover:text-brand">{m.in.name}</Link> <span className="text-xs text-muted-foreground">{m.in.team} · {m.in.pos}</span>
                <span className="block text-xs text-muted-foreground">{money(m.cost)}{on ? (paid ? " · −4 hit" : " · free transfer") : ""}</span>
              </div>
              <span className={`shrink-0 font-mono text-sm tabular-nums ${m.gain > 0 ? "text-emerald-300" : "text-rose-300"}`}>{sgn(m.gain)}</span>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 p-3 text-xs">
        <span>
          {chosen.length ? <>
            <b>{chosen.length}</b> move{chosen.length === 1 ? "" : "s"}: about <b className={gain - hits >= 0 ? "text-emerald-300" : "text-rose-300"}>{sgn(gain - hits)}</b> over 5 GWs
            {hits ? ` after −${hits}` : ""} · {cost > bank ? <span className="text-rose-300">needs {money(cost - bank)} more than your {money(bank)} bank</span> : `${money(bank - cost)} left in the bank`}
          </> : "Tick the moves you want."}
        </span>
        <button type="button" onClick={plan} disabled={busy || !chosen.length || !nextGw} className="press min-h-9 rounded-md border border-brand bg-brand-soft px-3 font-semibold disabled:opacity-60">
          {busy ? "Saving…" : `Plan these for GW${nextGw ?? ""}`}
        </button>
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">Points are our model&apos;s next-5-GW projections for your best XI and captain. Ticked moves are added up one by one, so the total is approximate; the Planner shows the exact team, club limits and bank.</p>
    </div>
  );
}

type SortKey = "priority" | "rank" | "gwPoints" | "lastSeason" | "best" | "median" | "strength" | "shared" | "reach";
const SORTS: { key: SortKey; label: string; higher: boolean }[] = [
  { key: "priority", label: "Our priority", higher: true },
  { key: "strength", label: "Squad strength", higher: true },
  { key: "rank", label: "Rank now", higher: false },
  { key: "gwPoints", label: "Last GW points", higher: true },
  { key: "lastSeason", label: "Last season", higher: false },
  { key: "best", label: "Best finish", higher: false },
  { key: "median", label: "5-season median", higher: false },
  { key: "shared", label: "Players you share", higher: true },
  { key: "reach", label: "Reach", higher: true },
];
const big = (v: number | null) => (v == null ? "–" : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `${Math.round(v / 1e3)}k` : v.toLocaleString("en-GB"));

/** The curated influencers, sortable by each metric; the app's priority is the default order. */
export function InfluencerTable({ rows, following }: { rows: InfluencerRow[]; following: number[] }) {
  const [sort, setSort] = React.useState<SortKey>("priority");
  const s = SORTS.find((x) => x.key === sort)!;
  const sorted = [...rows].sort((a, b) => {
    const x = a[sort], y = b[sort];
    if (x == null) return y == null ? 0 : 1;
    if (y == null) return -1;
    return s.higher ? y - x : x - y;
  });
  const th = (key: SortKey, label: string) => (
    <th className="whitespace-nowrap pb-1.5 pl-3 text-right font-medium">
      <button type="button" onClick={() => setSort(key)} className={sort === key ? "text-brand" : "hover:text-foreground"}>{label}{sort === key ? " ▾" : ""}</button>
    </th>
  );
  return (
    <div>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        Sort by
        <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="min-h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground">
          {SORTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </label>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="pb-1.5 font-medium">Creator</th>
              {th("priority", "Priority")}{th("strength", "Squad")}{th("rank", "Rank now")}{th("gwPoints", "Last GW")}
              {th("lastSeason", "Last season")}{th("best", "Best")}{th("median", "5-yr median")}{th("shared", "Shared")}{th("reach", "Reach")}
              <th className="pb-1.5 pl-3" />
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.entry} className="border-t border-border/60 align-middle">
                <td className="py-2 pr-2">
                  <div className="flex items-center gap-2">
                    {r.order && r.order <= 3 ? <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand">Pick {r.order}</span> : null}
                    <span className="min-w-0">
                      <Link href={`/experts/${r.entry}`} className="font-medium hover:text-brand">{r.name}</Link>
                      <span className="block text-xs text-muted-foreground">{r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer" className="hover:text-brand">{r.channel}</a> : r.channel}{r.captain ? ` · (C) ${r.captain}` : ""}</span>
                    </span>
                  </div>
                </td>
                <td className="whitespace-nowrap pl-3 text-right font-mono tabular-nums">{r.priority ?? "–"}</td>
                <td className="whitespace-nowrap pl-3 text-right font-mono tabular-nums">{r.strength?.toFixed(1) ?? "–"}</td>
                <td className="whitespace-nowrap pl-3 text-right font-mono tabular-nums">{big(r.rank)}</td>
                <td className="whitespace-nowrap pl-3 text-right font-mono tabular-nums">{r.gwPoints ?? "–"}</td>
                <td className="whitespace-nowrap pl-3 text-right font-mono tabular-nums">{big(r.lastSeason)}</td>
                <td className="whitespace-nowrap pl-3 text-right font-mono tabular-nums">{big(r.best)}</td>
                <td className="whitespace-nowrap pl-3 text-right font-mono tabular-nums" title={r.past.map((p) => `${p.season}: ${p.rank.toLocaleString("en-GB")}`).join("\n")}>{big(r.median)}<span className="block text-[10px] text-muted-foreground">{r.top10k} top-10k</span></td>
                <td className="whitespace-nowrap pl-3 text-right font-mono tabular-nums">{r.strength != null ? `${r.shared}/15` : "–"}</td>
                <td className="whitespace-nowrap pl-3 text-right font-mono tabular-nums">{r.reach ? big(r.reach) : r.channel === "X" ? "X" : "–"}</td>
                <td className="pl-3 text-right"><FollowButton entry={r.entry} following={following.includes(r.entry)} name={r.name} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
