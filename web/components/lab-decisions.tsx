"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save, Wand2, History, RotateCcw } from "lucide-react";
import { toast } from "@/components/toast";
import { MODEL_EVENT } from "@/components/active-model";
import {
  DECISIONS, DECISION_PRESETS, CAPTAIN_RULES, CHIPS, MAX_MODELS, cleanDecisions, describeDecisions,
  type Decisions, type DecisionKey, type Chip,
} from "@/lib/model-lab";
import type { SavedModel } from "@/components/model-lab";

// Lab › Decisions: how the optimizer plans your team with your model. Saved on the model (user_models.decisions,
// worker optimize.apply_decisions). Start from a planning style, then adjust in three plain groups.
const GROUPS: { title: string; blurb: string; keys: DecisionKey[] }[] = [
  { title: "Transfers", blurb: "How far ahead to look, and how freely to move.", keys: ["horizon", "decay", "hit_cost", "max_moves", "ft_value", "min_bank"] },
  { title: "Squad & chips", blurb: "Bench and how eagerly to play chips.", keys: ["bench", "chip_scale"] },
];

export function LabDecisions({ models: models0, nextGw }: { models: SavedModel[]; nextGw: number }) {
  const router = useRouter();
  const [models, setModels] = React.useState(models0);
  const start = models.find((m) => m.active) ?? models[0];
  const [id, setId] = React.useState<string | undefined>(start?.id);
  const [name, setName] = React.useState(start?.name ?? "My plan");
  const [dec, setDec] = React.useState<Decisions>(start?.decisions ?? {});
  const [busy, setBusy] = React.useState<string | null>(null);

  const pick = (m: SavedModel | undefined) => { setId(m?.id); setName(m?.name ?? "My plan"); setDec(m?.decisions ?? {}); };
  const set = (k: DecisionKey, v: number) => setDec((d) => cleanDecisions({ ...d, [k]: v }));
  const setChip = (c: Chip, v: "auto" | "save" | number) =>
    setDec((d) => { const chips = { ...(d.chips ?? {}) }; if (v === "auto") delete chips[c]; else chips[c] = v; return cleanDecisions({ ...d, chips }); });
  const summary = describeDecisions(dec);
  const full = !id && models.length >= MAX_MODELS;

  const post = async (url: string, body: unknown) => {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) toast(d.error ?? "Something went wrong", "error", "lab");
    return res.ok ? d : null;
  };
  const save = async (action: "save" | "activate") => {
    setBusy(action);
    try {
      const d = await post("/api/lab", { action, id, name, decisions: dec });
      if (!d) return;
      window.dispatchEvent(new Event(MODEL_EVENT)); // sidebar / top bar "Planning with" chip
      const nid = (d.id as string) ?? id!;
      setId(nid);
      setModels((ms) => {
        const old = ms.find((m) => m.id === nid);
        const me: SavedModel = { id: nid, name, dials: old?.dials ?? {}, decisions: dec, active: action === "activate" || !!old?.active };
        return [...ms.filter((m) => m.id !== nid).map((m) => (action === "activate" ? { ...m, active: false } : m)), me];
      });
      if (action === "save") toast("Decisions saved", "success", "lab");
      else toast(d.replanning ? "Re-planning your team with these decisions · ~2–3 min" : "Saved; your next plan uses them", d.replanning ? "loading" : "success", "lab");
      router.refresh();
    } finally {
      setBusy(null);
    }
  };
  const replay = async () => {
    setBusy("replay");
    try {
      const d = await post("/api/lab/replay", { name, model_id: id, decisions: dec });
      if (d) { toast("Replay started · 15–30 min", "loading", "lab"); router.push("/lab/replay"); }
    } finally {
      setBusy(null);
    }
  };

  const btn = "inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-sm disabled:opacity-60 sm:h-10 sm:px-3";
  return (
    <div className="mt-4 space-y-4 pb-40 md:pb-24">
      <section className="rounded-xl border border-border bg-card p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Decisions for</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          {models.map((m) => (
            <button key={m.id} type="button" onClick={() => pick(m)} className={`rounded-full border px-3 py-1 text-sm ${m.id === id ? "border-[#c084fc] bg-[#c084fc]/15" : "border-border"}`}>
              {m.name}{m.active ? " · in use" : ""}
            </button>
          ))}
          {models.length < MAX_MODELS ? (
            <button type="button" onClick={() => pick(undefined)} className={`rounded-full border px-3 py-1 text-sm ${!id ? "border-[#c084fc] bg-[#c084fc]/15" : "border-dashed border-border"}`}>+ New</button>
          ) : null}
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="Name" className="ml-auto h-9 w-44 rounded-md border border-border bg-background px-3 text-sm outline-none focus:border-[#c084fc]" />
        </div>
        {!id ? <p className="mt-2 text-xs text-muted-foreground">A new one uses Point Taken&apos;s projections with your decisions. To change the projections too, build it on My model.</p> : null}
      </section>

      <section>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Start from a planning style</p>
        <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {DECISION_PRESETS.map((p) => {
            const on = JSON.stringify(cleanDecisions(p.decisions)) === JSON.stringify(dec);
            return (
              <button key={p.id} type="button" onClick={() => setDec(cleanDecisions(p.decisions))}
                className={`rounded-lg border px-3 py-2 text-left ${on ? "border-[#c084fc] bg-[#c084fc]/10" : "border-border hover:border-[#c084fc]/60"}`}>
                <span className="block text-sm font-medium">{p.name}</span>
                <span className="block text-[11px] leading-snug text-muted-foreground">{p.blurb}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <p className="font-medium">Captain</p>
        <p className="text-xs text-muted-foreground">Who gets the armband each week.</p>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {CAPTAIN_RULES.map((r) => {
            const on = (dec.captain ?? "top") === r.id;
            return (
              <button key={r.id} type="button" onClick={() => setDec((d) => cleanDecisions({ ...d, captain: r.id }))}
                className={`rounded-lg border px-3 py-2 text-left ${on ? "border-[#c084fc] bg-[#c084fc]/10" : "border-border"}`} aria-pressed={on}>
                <span className="block text-sm font-medium">{r.label}</span>
                <span className="block text-[11px] text-muted-foreground">{r.help}</span>
              </button>
            );
          })}
        </div>
      </section>

      {GROUPS.map((g) => (
        <section key={g.title} className="rounded-xl border border-border bg-card p-4">
          <p className="font-medium">{g.title}</p>
          <p className="text-xs text-muted-foreground">{g.blurb}</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {g.keys.map((k) => {
              const d = DECISIONS.find((x) => x.key === k)!;
              const v = dec[k] ?? d.def;
              return (
                <label key={k} className="block">
                  <span className="flex items-baseline justify-between gap-2 text-sm">
                    <span>{d.label}</span>
                    <span className={`tabular-nums text-xs ${dec[k] !== undefined ? "font-semibold text-violet-700 dark:text-[#c084fc]" : "text-muted-foreground"}`}>{d.fmt(v)}</span>
                  </span>
                  <input type="range" min={d.min} max={d.max} step={d.step} value={k === "hit_cost" && v > 0 && v < 4 ? 4 : v} aria-label={d.label}
                    onChange={(e) => { let n = Number(e.target.value); if (k === "hit_cost" && n > 0 && n < 4) n = n < 2 ? 0 : 4; set(k, n); }}
                    className="w-full accent-[#c084fc]" />
                  <span className="block text-[11px] leading-snug text-muted-foreground">{d.help}</span>
                </label>
              );
            })}
          </div>
          {g.title === "Squad & chips" ? (
            <div className="mt-4 space-y-2">
              <p className="text-sm">When each chip may be played</p>
              {CHIPS.map((c) => {
                const r = dec.chips?.[c];
                const mode = r === undefined ? "auto" : r === "save" ? "save" : "from";
                return (
                  <div key={c} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="w-28">{c}</span>
                    <div className="inline-flex overflow-hidden rounded-md border border-border text-xs">
                      {([["auto", "When it pays"], ["from", "Not before"], ["save", "Save it"]] as const).map(([m, l]) => (
                        <button key={m} type="button" aria-pressed={mode === m}
                          onClick={() => setChip(c, m === "auto" ? "auto" : m === "save" ? "save" : Math.max(nextGw, typeof r === "number" ? r : nextGw + 4))}
                          className={`px-2.5 py-1.5 ${mode === m ? "bg-[#c084fc]/20 font-semibold" : "text-muted-foreground"}`}>{l}</button>
                      ))}
                    </div>
                    {mode === "from" ? (
                      <label className="inline-flex items-center gap-1 text-xs">GW
                        <input type="number" min={1} max={38} value={r as number} onChange={(e) => setChip(c, Math.min(38, Math.max(1, Number(e.target.value) || 1)))}
                          className="h-8 w-16 rounded-md border border-border bg-background px-2 text-sm" aria-label={`${c} not before gameweek`} />
                      </label>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </section>
      ))}

      {/* Sticky action bar: what's changed and what to do with it */}
      <div className="fixed inset-x-0 bottom-[calc(max(.75rem,env(safe-area-inset-bottom))+4.75rem)] z-30 border-y border-border bg-background/95 px-4 py-2.5 backdrop-blur native:bottom-0 md:bottom-0 md:left-56 md:border-b-0 lg:left-60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2">
          <p className="mr-auto min-w-0 basis-full truncate text-xs text-muted-foreground sm:basis-0 sm:flex-1" title={summary.join(" · ")}>
            {summary.length ? summary.join(" · ") : "Point Taken's usual settings"}
          </p>
          <button type="button" className={`${btn} border-border max-sm:hidden`} onClick={() => setDec({})} title="Back to the usual settings"><RotateCcw className="size-4" /></button>
          <button type="button" className={`${btn} border-border`} disabled={!!busy || full} onClick={() => save("save")}>
            {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}Save
          </button>
          <button type="button" className={`${btn} border-border`} disabled={!!busy} onClick={replay}>
            {busy === "replay" ? <Loader2 className="size-4 animate-spin" /> : <History className="size-4" />}<span className="sm:hidden">Replay</span><span className="hidden sm:inline">Test on last season</span>
          </button>
          <button type="button" className={`${btn} border-[#c084fc] bg-[#c084fc]/20 font-semibold`} disabled={!!busy || full} onClick={() => save("activate")}>
            {busy === "activate" ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />}Plan with these
          </button>
        </div>
      </div>
    </div>
  );
}
