"use client";

import * as React from "react";
import { Lock, Ban, X, Loader2 } from "lucide-react";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { toast } from "@/components/toast";

export type Pinned = { id: number; name: string };
type Hit = { fpl_id: number; web_name: string; position: string };

// Lock / ban in the optimizer: force players into every week of the plan, or keep them out of it, then re-plan
// (api/plan-lock → worker optimize.py FORCE). onReplan starts the "waiting for the new plan" poll.
export function LockBan({ lock: lock0, ban: ban0, disabled, onReplan }: { lock: Pinned[]; ban: Pinned[]; disabled?: boolean; onReplan: () => void }) {
  const [lock, setLock] = React.useState(lock0);
  const [ban, setBan] = React.useState(ban0);
  const [q, setQ] = React.useState("");
  const [hits, setHits] = React.useState<Hit[]>([]);
  const [saving, setSaving] = React.useState(false);
  const dirty = JSON.stringify([lock, ban].map((l) => l.map((p) => p.id).sort())) !== JSON.stringify([lock0, ban0].map((l) => l.map((p) => p.id).sort()));

  React.useEffect(() => {
    const term = q.trim();
    const t = setTimeout(async () => {
      if (term.length < 2) return setHits([]);
      const { data } = await createBrowserSupabase().from("players").select("fpl_id, web_name, position")
        .ilike("web_name", `%${term.replace(/[%_]/g, "")}%`).neq("status", "u").order("now_cost", { ascending: false }).limit(6);
      setHits((data ?? []) as Hit[]);
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  const add = (h: Hit, to: "lock" | "ban") => {
    const p = { id: h.fpl_id, name: h.web_name };
    setLock((l) => (to === "lock" ? [...l.filter((x) => x.id !== p.id), p].slice(0, 6) : l.filter((x) => x.id !== p.id)));
    setBan((b) => (to === "ban" ? [...b.filter((x) => x.id !== p.id), p].slice(0, 15) : b.filter((x) => x.id !== p.id)));
    setQ("");
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/plan-lock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lock: lock.map((p) => p.id), ban: ban.map((p) => p.id) }) });
      const d = await res.json();
      if (!res.ok) { toast(d.error ?? "Couldn't save", "error", "optimize"); return; }
      if (d.replanning) { toast("Re-planning with your locks and bans · ~1–2 min", "loading", "optimize"); onReplan(); }
      else toast("Saved; they apply from the next plan", "success", "optimize");
    } finally {
      setSaving(false);
    }
  };

  const chip = (p: Pinned, kind: "lock" | "ban") => (
    <span key={p.id} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${kind === "lock" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200" : "border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-200"}`}>
      {kind === "lock" ? <Lock className="size-3" /> : <Ban className="size-3" />}{p.name}
      <button type="button" aria-label={`Remove ${p.name}`} disabled={disabled} onClick={() => (kind === "lock" ? setLock : setBan)((l) => l.filter((x) => x.id !== p.id))}><X className="size-3" /></button>
    </span>
  );

  return (
    <div className="mt-3 border-t border-border/60 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Lock / ban</span>
        {lock.map((p) => chip(p, "lock"))}
        {ban.map((p) => chip(p, "ban"))}
        {!lock.length && !ban.length ? <span className="text-xs text-muted-foreground">Force a player into every week of the plan, or keep one out</span> : null}
      </div>
      <div className="relative mt-2 flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} disabled={disabled} placeholder="Search a player…" aria-label="Search a player to lock or ban"
          className="h-9 w-56 rounded-md border border-border bg-background px-3 text-sm outline-none focus:border-brand" />
        {dirty ? (
          <button type="button" onClick={save} disabled={disabled || saving} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-brand bg-brand-soft px-3 text-sm font-semibold disabled:opacity-60">
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}Save &amp; re-plan
          </button>
        ) : null}
        {hits.length ? (
          <ul className="absolute left-0 top-10 z-20 w-72 rounded-md border border-border bg-card p-1 shadow-lg">
            {hits.map((h) => (
              <li key={h.fpl_id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted/50">
                <span className="w-8 text-[10px] text-muted-foreground">{h.position}</span>
                <span className="flex-1 truncate">{h.web_name}</span>
                <button type="button" onClick={() => add(h, "lock")} className="inline-flex items-center gap-1 rounded border border-emerald-500/40 px-1.5 text-xs text-emerald-300"><Lock className="size-3" />Lock</button>
                <button type="button" onClick={() => add(h, "ban")} className="inline-flex items-center gap-1 rounded border border-rose-500/40 px-1.5 text-xs text-rose-300"><Ban className="size-3" />Ban</button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
