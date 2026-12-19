"use client";

import { PlayerLink } from "@/components/player-link";
import * as React from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Loader2, RotateCcw, Save, Wand2, Trash2, ChevronDown, ChevronRight, X, Search } from "lucide-react";
import { toast } from "@/components/toast";
import { MODEL_EVENT } from "@/components/active-model";
import {
  DIALS, GROUPS, PRESETS, DEFAULT_DIALS, MAX_MODELS, cleanDials, labContext, labXp, bestXi,
  type Dials, type DialKey, type Decisions, type LabRow, type LabParts, type Position,
} from "@/lib/model-lab";

export type LabPlayer = LabRow & { name: string; team: number; club: string };
export type SavedModel = { id: string; name: string; dials: Partial<Dials>; decisions: Decisions; active: boolean };
export type PastGw = { gw: number; rows: (LabPlayer & { actual: number })[] };

const POS: (Position | "ALL")[] = ["ALL", "GK", "DEF", "MID", "FWD"];
const PART_LABELS: [keyof LabParts, string][] = [
  ["app", "Appearance"], ["goals", "Goals"], ["assist", "Assists"], ["cs", "Clean sheet"], ["saves", "Saves"],
  ["defcon", "DefCon"], ["bonus", "Bonus"], ["ded", "Cards/conceded"], ["crowd", "Trends"], ["adj", "Tilts"],
];
const f1 = (v: number) => v.toFixed(1);
const fmtDial = (key: DialKey, v: number) => {
  const d = DIALS.find((x) => x.key === key)!;
  if (d.kind === "toggle") return v >= 0.5 ? "On" : "Off";
  if (d.kind === "tilt") return v === 0 ? "Off" : `${v > 0 ? "+" : ""}${v.toFixed(2)}`;
  return `×${v.toFixed(2)}`;
};

/** XI actual points with the top projected player as captain (points doubled). */
function xiActual(rows: { pos: Position; team: number; xp: number; actual: number }[]) {
  const xi = bestXi(rows);
  const cap = xi.reduce((a, b) => (b.xp > a.xp ? b : a), xi[0]);
  return xi.reduce((s, p) => s + p.actual, 0) + (cap?.actual ?? 0);
}

export function ModelLab({ gw, rows, models: models0, past }: { gw: number | null; rows: LabPlayer[]; models: SavedModel[]; past: PastGw[] }) {
  const router = useRouter();
  const [models, setModels] = React.useState(models0);
  const active = models.find((m) => m.active);
  const start = active ?? models[0];
  const [id, setId] = React.useState<string | undefined>(start?.id);
  const [name, setName] = React.useState(start?.name ?? "My model");
  const [dials, setDials] = React.useState<Dials>(cleanDials({ ...DEFAULT_DIALS, ...(start?.dials ?? {}) }));
  const [pos, setPos] = React.useState<Position | "ALL">("ALL");
  const [open, setOpen] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const ctx = React.useMemo(() => labContext(rows), [rows]);
  const scored = React.useMemo(() => {
    const pt = rows.map((r) => ({ ...r, xp: r.x.total }));
    const ptRank = new Map([...pt].sort((a, b) => b.xp - a.xp).map((p, i) => [p.id, i + 1]));
    const mine = rows.map((r) => { const o = labXp(r, dials, ctx); return { ...r, xp: o.xp, parts: o.parts, pt: r.x.total, ptRank: ptRank.get(r.id) ?? 999 }; });
    const sorted = [...mine].sort((a, b) => b.xp - a.xp).map((p, i) => ({ ...p, rank: i + 1 }));
    return { mine: sorted, xiMine: bestXi(sorted), xiPt: bestXi(pt) };
  }, [rows, dials, ctx]);

  const changed = DIALS.filter((d) => dials[d.key] !== d.def);
  const ptParts = React.useCallback((r: LabRow) => labXp(r, DEFAULT_DIALS, ctx).parts, [ctx]);

  const track = React.useMemo(() => past.map(({ gw: g, rows: rs }) => {
    const c = labContext(rs);
    const mine = rs.map((r) => ({ ...r, xp: labXp(r, dials, c).xp }));
    const pt = rs.map((r) => ({ ...r, xp: r.x.total }));
    const rmse = (a: { xp: number; actual: number }[]) => Math.sqrt(a.reduce((s, p) => s + (p.xp - p.actual) ** 2, 0) / Math.max(1, a.length));
    return { gw: g, mineXi: xiActual(mine), ptXi: xiActual(pt), mineRmse: rmse(mine), ptRmse: rmse(pt) };
  }), [past, dials]);

  const load = (m: SavedModel | undefined) => {
    setId(m?.id);
    setName(m?.name ?? "My model");
    setDials(cleanDials({ ...DEFAULT_DIALS, ...(m?.dials ?? {}) }));
  };
  const preset = (pid: string) => {
    const p = PRESETS.find((x) => x.id === pid)!;
    setDials(cleanDials({ ...DEFAULT_DIALS, ...p.dials }));
    setName(p.name); // the preset's exact name; edit it in the box before saving
  };

  const call = async (action: string, extra?: Record<string, unknown>) => {
    setBusy(action);
    try {
      const res = await fetch("/api/lab", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, id, name, dials, ...extra }) });
      const d = await res.json();
      if (!res.ok) { toast(d.error ?? "Couldn't save", "error", "lab"); return null; }
      window.dispatchEvent(new Event(MODEL_EVENT)); // sidebar / top bar "Planning with" chip
      return d as { id?: string; replanning?: boolean };
    } finally {
      setBusy(null);
    }
  };
  const saveAs = async (action: "save" | "activate") => {
    const d = await call(action);
    if (!d) return;
    const nid = d.id ?? id!;
    setId(nid);
    setModels((ms) => {
      const rest = ms.filter((m) => m.id !== nid).map((m) => (action === "activate" ? { ...m, active: false } : m));
      const old = ms.find((m) => m.id === nid);
      const me = { id: nid, name, dials, decisions: old?.decisions ?? {}, active: action === "activate" || !!old?.active };
      return [...rest, me];
    });
    if (action === "save") toast("Model saved", "success", "lab");
    else toast(d.replanning ? "Re-planning your team with your model · ~1–2 min" : "Saved; your next plan uses this model", d.replanning ? "loading" : "success", "lab");
    router.refresh();
  };
  const stop = async () => {
    const d = await call("deactivate");
    if (!d) return;
    setModels((ms) => ms.map((m) => ({ ...m, active: false })));
    toast(d.replanning ? "Back to Point Taken's model · re-planning" : "Back to Point Taken's model", d.replanning ? "loading" : "success", "lab");
  };
  const remove = async () => {
    if (!id || !confirm(`Delete "${name}"?`)) return;
    const d = await call("delete");
    if (!d) return;
    const left = models.filter((m) => m.id !== id);
    setModels(left);
    load(left[0]);
    toast("Model deleted", "success", "lab");
  };

  const view = scored.mine.filter((p) => pos === "ALL" || p.pos === pos);
  const [all, setAll] = React.useState(false);
  const movers = scored.mine.filter((p) => p.rank <= 60 || p.ptRank <= 60).map((p) => ({ ...p, move: p.ptRank - p.rank }));
  const up = [...movers].sort((a, b) => b.move - a.move).filter((p) => p.move > 0).slice(0, 6);
  const down = [...movers].sort((a, b) => a.move - b.move).filter((p) => p.move < 0).slice(0, 6);
  const capMine = scored.xiMine.reduce((a, b) => (b.xp > a.xp ? b : a), scored.xiMine[0]);
  const capPt = scored.xiPt.reduce((a, b) => (b.xp > a.xp ? b : a), scored.xiPt[0]);
  const overlap = scored.xiMine.filter((p) => scored.xiPt.some((q) => q.id === p.id)).length;
  const sumT = track.reduce((s, t) => ({ m: s.m + t.mineXi, p: s.p + t.ptXi }), { m: 0, p: 0 });

  const btn = "inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm disabled:opacity-60";
  return (
    <div className="mt-4 space-y-4">
      {/* Models + presets */}
      <section className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Your models</span>
          {models.map((m) => (
            <button key={m.id} type="button" onClick={() => load(m)} className={`rounded-full border px-3 py-1 text-xs ${m.id === id ? "border-brand bg-brand-soft" : "border-border"}`}>
              {m.name}{m.active ? " · planning" : ""}
            </button>
          ))}
          {models.length < MAX_MODELS ? (
            <button type="button" onClick={() => load(undefined)} className={`rounded-full border px-3 py-1 text-xs ${!id ? "border-brand bg-brand-soft" : "border-dashed border-border"}`}>+ New</button>
          ) : null}
          <span className="ml-auto text-xs text-muted-foreground">{active ? <>Your plan uses <b className="text-foreground">{active.name}</b></> : "Your plan uses Point Taken's model"}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="Model name" className="h-9 w-52 rounded-md border border-border bg-background px-3 text-sm outline-none focus:border-brand" />
          <button type="button" className={`${btn} border-border`} disabled={!!busy || (!id && models.length >= MAX_MODELS)} onClick={() => saveAs("save")}>
            {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}Save
          </button>
          <button type="button" className={`${btn} border-brand bg-brand-soft font-semibold`} disabled={!!busy || (!id && models.length >= MAX_MODELS)} onClick={() => saveAs("activate")}>
            {busy === "activate" ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />}Plan with this model
          </button>
          {active ? <button type="button" className={`${btn} border-border`} disabled={!!busy} onClick={stop}>Use Point Taken&apos;s</button> : null}
          <button type="button" className={`${btn} border-border`} onClick={() => setDials(DEFAULT_DIALS)}><RotateCcw className="size-4" />Reset</button>
          {id ? <button type="button" aria-label="Delete model" className={`${btn} border-border text-rose-300`} disabled={!!busy} onClick={remove}><Trash2 className="size-4" /></button> : null}
        </div>
        <div data-tour="lab-start" className="mt-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Start from a model</p>
          <div className="mt-1.5 flex gap-2 overflow-x-auto pb-1">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" title={p.blurb} onClick={() => preset(p.id)} className="shrink-0 rounded-lg border border-border px-3 py-2 text-left hover:border-brand">
                <span className="block text-sm font-medium">{p.name}</span>
                <span className="block w-48 truncate text-[11px] text-muted-foreground">{p.blurb}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Dials */}
        <section className="space-y-3">
          {GROUPS.map((g, gi) => {
            const ds = DIALS.filter((d) => d.group === g.id);
            const moved = ds.filter((d) => dials[d.key] !== d.def).length;
            return (
              <details key={g.id} open={gi === 0} className="group rounded-xl border border-border bg-card">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3">
                  <span className="font-medium">{g.title}</span>
                  {moved ? <span className="rounded-full bg-brand-soft px-2 text-[11px]">{moved} changed</span> : null}
                  <ChevronDown className="ml-auto size-4 transition group-open:rotate-180" />
                </summary>
                <div className="space-y-3 border-t border-border/60 px-4 py-3">
                  <p className="text-xs text-muted-foreground">{g.blurb}</p>
                  {ds.map((d) => (
                    <label key={d.key} className="block">
                      <span className="flex items-baseline justify-between gap-2 text-sm">
                        <span>{d.label}</span>
                        <span className={`tabular-nums text-xs ${dials[d.key] !== d.def ? "text-brand" : "text-muted-foreground"}`}>{fmtDial(d.key, dials[d.key])}</span>
                      </span>
                      <input type="range" min={d.min} max={d.max} step={d.step} value={dials[d.key]} aria-label={d.label}
                        onChange={(e) => setDials((x) => ({ ...x, [d.key]: Number(e.target.value) }))} className="w-full accent-[var(--brand)]" />
                      <span className="block text-[11px] leading-snug text-muted-foreground">{d.help}</span>
                    </label>
                  ))}
                </div>
              </details>
            );
          })}
          <Link href="/lab/decisions" className="flex items-center justify-between rounded-xl border border-[#c084fc]/40 bg-[#c084fc]/5 px-4 py-3 text-sm hover:border-[#c084fc]">
            <span><b>Next: set how you plan</b><span className="block text-xs text-muted-foreground">Weeks ahead, hits, captain style, bank and chips</span></span>
            <ChevronRight className="size-4" />
          </Link>
        </section>

        {/* Results */}
        <section className="space-y-4">
          {!gw || !rows.length ? (
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">No projections yet for the next gameweek.</p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2">
                <Tile label="Your captain" value={capMine?.name ?? "–"} sub={`Point Taken: ${capPt?.name ?? "–"}`} />
                <Tile label="Same XI picks" value={`${overlap}/11`} sub={`${changed.length} dial${changed.length === 1 ? "" : "s"} changed`} />
                <Tile label={`GW${gw} top XI`} value={f1(scored.xiMine.reduce((s, p) => s + p.xp, 0))} sub="your model's points" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <XiList title="Your best XI" xi={scored.xiMine} cap={capMine?.id} other={scored.xiPt} />
                <XiList title="Point Taken's best XI" xi={scored.xiPt} cap={capPt?.id} other={scored.xiMine} />
              </div>
              <p className="-mt-2 text-[11px] text-muted-foreground">Best XI with no budget, max 3 per club: who each model rates. Your own squad is planned with your bank on the Transfers page.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Movers title="Your model rates higher" list={up} tone="text-emerald-300" />
                <Movers title="Your model rates lower" list={down} tone="text-rose-300" />
              </div>
              <div className="rounded-xl border border-border bg-card">
                <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 px-3 py-2">
                  <span className="mr-auto text-sm font-medium">GW{gw} projections</span>
                  {POS.map((p) => (
                    <button key={p} type="button" onClick={() => setPos(p)} className={`rounded-full px-2.5 py-0.5 text-xs ${pos === p ? "bg-brand-soft text-foreground" : "text-muted-foreground"}`}>{p === "ALL" ? "All" : p}</button>
                  ))}
                </div>
                <ProjTable rows={view.slice(0, 10)} open={open} setOpen={setOpen} ptParts={ptParts} />
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">Top 10 of {view.length}. Tap a player to see which parts your dials changed.</p>
                  <button type="button" onClick={() => setAll(true)} className="rounded-md border border-border px-3 py-1.5 text-xs font-semibold hover:border-brand">View all {view.length} players</button>
                </div>
                {all ? <AllProjections gw={gw} rows={scored.mine} pos0={pos} ptParts={ptParts} onClose={() => setAll(false)} /> : null}
              </div>
            </>
          )}

          <div className="rounded-xl border border-border bg-card p-4">
            <p className="font-medium">Track record on actual points</p>
            {track.length ? (
              <>
                <table className="mt-2 w-full text-sm">
                  <thead className="text-[11px] uppercase text-muted-foreground">
                    <tr><th className="text-left">GW</th><th className="text-right">Your XI scored</th><th className="text-right">Point Taken&apos;s XI</th><th className="text-right">Your error</th><th className="text-right">Our error</th></tr>
                  </thead>
                  <tbody>
                    {track.map((t) => (
                      <tr key={t.gw} className="border-t border-border/40">
                        <td className="py-1">GW{t.gw}</td>
                        <td className={`text-right tabular-nums ${t.mineXi > t.ptXi ? "text-emerald-300" : t.mineXi < t.ptXi ? "text-rose-300" : ""}`}>{t.mineXi}</td>
                        <td className="text-right tabular-nums">{t.ptXi}</td>
                        <td className="text-right tabular-nums">{t.mineRmse.toFixed(2)}</td>
                        <td className="text-right tabular-nums">{t.ptRmse.toFixed(2)}</td>
                      </tr>
                    ))}
                    <tr className="border-t border-border font-semibold"><td className="py-1">Total</td><td className="text-right tabular-nums">{sumT.m}</td><td className="text-right tabular-nums">{sumT.p}</td><td colSpan={2} /></tr>
                  </tbody>
                </table>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Each model&apos;s best XI (captain doubled) from the projections made at the deadline, against what those players actually scored. Error = typical miss per player (lower is better).
                  {track.length < 6 ? " A few gameweeks is a small sample: luck swings single weeks a lot." : ""} Form, ICT and price dials use today&apos;s values.
                </p>
              </>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">Scores appear after the next deadline: from then on every gameweek&apos;s projections are kept with their parts, so any model, including ones you build later, can be scored on what actually happened.</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2.5">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="truncate font-display text-xl">{value}</p>
      <p className="truncate text-[11px] text-muted-foreground">{sub}</p>
    </div>
  );
}

function XiList({ title, xi, cap, other }: { title: string; xi: { id: number; name: string; pos: Position; club: string; xp: number }[]; cap?: number; other: { id: number }[] }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="text-sm font-medium">{title}</p>
      <ul className="mt-1.5 space-y-0.5 text-sm">
        {xi.map((p) => (
          <li key={p.id} className="flex items-center gap-2">
            <span className="w-8 text-[10px] text-muted-foreground">{p.pos}</span>
            <span className={`flex-1 truncate ${other.some((o) => o.id === p.id) ? "" : "text-brand"}`}><PlayerLink id={p.id} name={p.name} />{p.id === cap ? " (C)" : ""}</span>
            <span className="text-[11px] text-muted-foreground">{p.club}</span>
            <span className="w-9 text-right tabular-nums">{f1(p.xp)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Movers({ title, list, tone }: { title: string; list: { id: number; name: string; club: string; rank: number; ptRank: number; move: number }[]; tone: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="text-sm font-medium">{title}</p>
      {list.length ? (
        <ul className="mt-1.5 space-y-0.5 text-sm">
          {list.map((p) => (
            <li key={p.id} className="flex items-center gap-2">
              <span className="flex-1 truncate"><PlayerLink id={p.id} name={p.name} /> <span className="text-[11px] text-muted-foreground">{p.club}</span></span>
              <span className="text-[11px] text-muted-foreground">#{p.ptRank > 900 ? "–" : p.ptRank} → #{p.rank}</span>
              <span className={`w-10 text-right tabular-nums ${tone}`}>{p.move > 0 ? "↑" : "↓"}{Math.abs(p.move)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-xs text-muted-foreground">Same as Point Taken&apos;s ranking.</p>}
    </div>
  );
}

function PartsRow({ mine, pt }: { mine: LabParts; pt: LabParts }) {
  const shown = PART_LABELS.filter(([k]) => Math.abs(mine[k]) >= 0.05 || Math.abs(pt[k]) >= 0.05);
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {shown.map(([k, label]) => {
        const d = mine[k] - pt[k];
        return (
          <span key={k}>
            <span className="text-muted-foreground">{label} </span>
            <span className="tabular-nums">{f1(mine[k])}</span>
            {Math.abs(d) >= 0.05 ? <span className={`ml-1 tabular-nums ${d > 0 ? "text-emerald-300" : "text-rose-300"}`}>({d > 0 ? "+" : ""}{f1(d)})</span> : null}
          </span>
        );
      })}
    </div>
  );
}

type ProjRow = LabPlayer & { xp: number; parts: LabParts; pt: number; ptRank: number; rank: number };

/** Projection rows (yours vs Point Taken's); tap a row for its parts. */
function ProjTable({ rows, open, setOpen, ptParts }: { rows: ProjRow[]; open: number | null; setOpen: (id: number | null) => void; ptParts: (r: LabRow) => LabParts }) {
  return (
    <table className="w-full text-sm">
      <thead className="text-[11px] uppercase text-muted-foreground">
        <tr><th className="px-3 py-1.5 text-left">#</th><th className="text-left">Player</th><th className="text-right">Point Taken</th><th className="text-right">Yours</th><th className="px-3 text-right">Change</th></tr>
      </thead>
      <tbody>
        {rows.map((p) => {
          const d = p.xp - p.pt;
          return (
            <React.Fragment key={p.id}>
              <tr className="cursor-pointer border-t border-border/40 hover:bg-muted/40" onClick={() => setOpen(open === p.id ? null : p.id)}>
                <td className="px-3 py-1.5 tabular-nums text-muted-foreground">{p.rank}</td>
                <td><span className="font-medium"><PlayerLink id={p.id} name={p.name} /></span> <span className="text-[11px] text-muted-foreground">{p.pos} · {p.club} · £{(p.cost / 10).toFixed(1)}m</span></td>
                <td className="text-right tabular-nums text-muted-foreground">{f1(p.pt)}</td>
                <td className="text-right font-semibold tabular-nums">{f1(p.xp)}</td>
                <td className={`px-3 text-right tabular-nums ${Math.abs(d) < 0.05 ? "text-muted-foreground" : d > 0 ? "text-emerald-300" : "text-rose-300"}`}>{d > 0 ? "+" : ""}{f1(d)}</td>
              </tr>
              {open === p.id ? (
                <tr className="bg-muted/20"><td colSpan={5} className="px-3 py-2"><PartsRow mine={p.parts} pt={ptParts(p)} /></td></tr>
              ) : null}
            </React.Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

/** Popup with every player's projection: search, position filter, sort by yours / ours / change. */
function AllProjections({ gw, rows, pos0, ptParts, onClose }: { gw: number | null; rows: ProjRow[]; pos0: Position | "ALL"; ptParts: (r: LabRow) => LabParts; onClose: () => void }) {
  const [pos, setPos] = React.useState(pos0);
  const [q, setQ] = React.useState("");
  const [sort, setSort] = React.useState<"xp" | "pt" | "change">("xp");
  const [open, setOpen] = React.useState<number | null>(null);
  React.useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", esc); };
  }, [onClose]);
  const needle = q.trim().toLowerCase();
  const list = rows
    .filter((p) => (pos === "ALL" || p.pos === pos) && (!needle || p.name.toLowerCase().includes(needle) || p.club.toLowerCase().includes(needle)))
    .sort((a, b) => (sort === "xp" ? b.xp - a.xp : sort === "pt" ? b.pt - a.pt : Math.abs(b.xp - b.pt) - Math.abs(a.xp - a.pt)));
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={onClose} role="presentation">
      <div role="dialog" aria-modal="true" aria-label={`GW${gw} projections, all players`} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-2xl border border-border/60 bg-card shadow-2xl sm:max-w-3xl sm:rounded-2xl">
        <div className="space-y-2 border-b border-border/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="font-display text-lg">GW{gw} projections · all {rows.length} players</p>
            <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-full hover:bg-accent"><X className="size-4" /></button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-9 min-w-0 flex-1 basis-44 items-center gap-2 rounded-md border border-border bg-background px-3">
              <Search className="size-4 text-muted-foreground" aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search player or club" aria-label="Search player or club" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
            </label>
            <div className="flex gap-1">
              {POS.map((p) => (
                <button key={p} type="button" onClick={() => setPos(p)} className={`rounded-full px-2.5 py-1 text-xs ${pos === p ? "bg-brand-soft text-foreground" : "text-muted-foreground"}`}>{p === "ALL" ? "All" : p}</button>
              ))}
            </div>
            <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort by" className="h-9 rounded-md border border-border bg-background px-2 text-xs">
              <option value="xp">Sort: yours</option>
              <option value="pt">Sort: Point Taken</option>
              <option value="change">Sort: biggest change</option>
            </select>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {list.length ? <ProjTable rows={list} open={open} setOpen={setOpen} ptParts={ptParts} /> : <p className="p-4 text-sm text-muted-foreground">No players match.</p>}
        </div>
        <p className="border-t border-border/60 px-4 py-2 text-[11px] text-muted-foreground">{list.length} shown · # is the rank on your model · tap a player for its parts</p>
      </div>
    </div>,
    document.body,
  );
}
