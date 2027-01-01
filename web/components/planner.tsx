"use client";

import { PlayerLink } from "@/components/player-link";
import * as React from "react";
import { ChevronLeft, ChevronRight, RotateCcw, Search, Undo2, X } from "lucide-react";
import { pitchTotal } from "@/lib/pitch-total";
import { SquadPitch, type SquadPlayer } from "@/components/squad-pitch";
import { createBrowserSupabase } from "@/lib/supabase/client";
import {
  CHIPS, HIT, MAX_FT, addMove, candidates, chipsFor, simulate, xpRest,
  type Chip, type Lineup, type Plan, type PlanData, type PPlayer, type WeekState,
} from "@/lib/planner";

// Transfers → "Optimizer plan" (read-only: the optimizer's transfer path, week by week) and "Planner" (your
// own plan: tap a player to sell, pick a replacement, set a chip, step to the next week). Maths: lib/planner.ts.

const money = (t: number) => `£${(t / 10).toFixed(1)}m`;
const chipLabel = (c: Chip | null | undefined) => CHIPS.find((x) => x.key === c)?.label ?? "";

export function PlanWeeks({
  data, initial, editable = false, userId, optimizerPlan, week0, chipNotes, done,
}: {
  data: PlanData;
  initial: Plan;
  editable?: boolean;
  userId?: string;
  optimizerPlan?: Plan; // Planner: "Start from the optimizer's plan"
  week0?: Lineup | null; // Optimizer plan: the optimizer's own XI and captain for this week
  chipNotes?: Record<number, string>; // Optimizer plan: the chip it plans for a week
  done?: { gw: number; label: string; n: number }; // transfers already made in FPL this GW (the plan starts after them)
}) {
  const byId = React.useMemo(() => new Map(data.players.map((p) => [p.id, p])), [data.players]);
  const [plan, setPlan] = React.useState<Plan>(initial);
  const [wi, setWi] = React.useState(0);
  const [picking, setPicking] = React.useState<number | null>(null);
  const [save, setSave] = React.useState<"idle" | "saving" | "saved" | "error">("idle");
  const weeks = React.useMemo(() => {
    const out = simulate(data, plan, byId);
    // This week shows the optimizer's own XI and captain, so its points must be theirs too.
    if (week0 && out[0]) {
      const ps = (ids: number[]) => ids.map((id) => ({ is_captain: id === week0.cap, xp_next: byId.get(id)?.xp[0] ?? 0 }));
      out[0] = { ...out[0], lineup: week0, pts: pitchTotal(ps(week0.start), ps(week0.bench), out[0].chip, out[0].hits) };
    }
    return out;
  }, [data, plan, byId, week0]);
  const w = weeks[wi];

  // Planner: save to the account (table planner, migration 0019), a moment after the last change.
  const first = React.useRef(true);
  React.useEffect(() => {
    if (!editable || !userId) return;
    if (first.current) { first.current = false; return; }
    const t = setTimeout(async () => {
      setSave("saving");
      const { error } = await createBrowserSupabase()
        .from("planner")
        .upsert({ user_id: userId, plan, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      setSave(error ? "error" : "saved");
    }, 800);
    return () => clearTimeout(t);
  }, [plan, editable, userId]);

  if (!w) return null;
  const setWeek = (gw: number, f: (wp: Plan["weeks"][string]) => Plan["weeks"][string]) =>
    setPlan((p) => ({ ...p, weeks: { ...p.weeks, [String(gw)]: f(p.weeks[String(gw)] ?? { moves: [] }) } }));

  const lineup = w.lineup;
  const boughtNow = new Set(w.moves.map((m) => m.in));
  const toSP = (id: number): SquadPlayer => {
    const p = byId.get(id)!;
    return {
      fpl_id: id, web_name: p.name, position: p.pos, team_short: p.team, now_cost: p.price, status: p.status,
      is_captain: lineup.cap === id, is_vice_captain: lineup.vice === id,
      xp_next: p.xp[wi] ?? 0, xp_horizon: xpRest(p, wi), ownership: p.own, isNew: boughtNow.has(id),
      why: [`GW${w.gw}: ${(p.xp[wi] ?? 0).toFixed(1)} projected pts`, `${xpRest(p, wi).toFixed(1)} pts from GW${w.gw} to GW${data.gws.at(-1)}`],
    };
  };
  const starters = lineup.start.filter((id) => byId.has(id)).map(toSP);
  const byPos = (pos: string) => starters.filter((p) => p.position === pos);
  const freeLeft = w.chip === "wildcard" || w.chip === "freehit" ? null : Math.max(0, w.ft - w.used);
  const nextFt = w.chip === "wildcard" || w.chip === "freehit" ? w.ft : Math.min(MAX_FT, Math.max(0, w.ft - w.used) + 1);
  const total = weeks.reduce((s, x) => s + x.pts, 0);
  const avail = editable ? chipsFor(w.gw, data, plan) : [];

  return (
    <div className="space-y-4">
      {/* weeks strip */}
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Previous week" disabled={wi === 0} onClick={() => setWi(wi - 1)} className="press flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card disabled:opacity-30">
          <ChevronLeft className="size-4" />
        </button>
        <div className="fade-right flex flex-1 gap-1.5 overflow-x-auto pr-8 [scrollbar-width:none]">
          {weeks.map((x, i) => (
            <button
              key={x.gw}
              type="button"
              onClick={() => setWi(i)}
              className={`min-w-16 shrink-0 rounded-lg border px-2 py-1.5 text-center ${i === wi ? "border-sky-400/60 bg-sky-500/15" : "border-border bg-card hover:bg-accent"}`}
            >
              <div className="text-xs font-semibold">GW{x.gw}</div>
              <div className="text-[11px] tabular-nums text-muted-foreground">{x.pts.toFixed(1)} pts</div>
              <div className="text-[10px] text-muted-foreground">
                {x.chip ? chipLabel(x.chip) : chipNotes?.[x.gw] ? chipNotes[x.gw] : x.used ? `${x.used} move${x.used === 1 ? "" : "s"}${x.hits ? ` −${x.hits * HIT}` : ""}` : "—"}
              </div>
            </button>
          ))}
        </div>
        <button type="button" aria-label="Next week" disabled={wi === weeks.length - 1} onClick={() => setWi(wi + 1)} className="press flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card disabled:opacity-30">
          <ChevronRight className="size-4" />
        </button>
      </div>

      {/* this week's numbers */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={`Free transfers (GW${w.gw})`} value={freeLeft == null ? "Unlimited" : `${freeLeft} left`} sub={freeLeft == null ? chipLabel(w.chip) : done && done.gw === w.gw ? `${w.ft + done.n} available · ${w.used + done.n} used (${done.n} done in FPL)` : `${w.ft} available · ${w.used} used`} />
        <Stat label="Hits" value={w.hits ? `−${w.hits * HIT} pts` : "None"} sub={w.hits ? `${w.hits} transfer${w.hits === 1 ? "" : "s"} over the free ones` : undefined} />
        <Stat label="In the bank" value={money(w.bank)} sub={w.bank < 0 ? "Over budget" : `was ${money(w.bankBefore)}`} warn={w.bank < 0} />
        <Stat label={`Projected GW${w.gw}`} value={`${w.pts.toFixed(1)} pts`} sub={`${total.toFixed(0)} over ${weeks.length} GWs`} />
      </div>

      {/* moves + chip */}
      <div className="rounded-2xl border border-border bg-card px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">GW{w.gw} transfers</span>
          {done && done.gw === w.gw ? <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs">{done.label} <span className="text-emerald-300">✓ done in FPL</span></span> : null}
          {w.moves.length === 0 && !(done && done.gw === w.gw) ? <span className="text-muted-foreground">{editable ? "None yet: tap Sell under a player on the pitch" : "None: roll the free transfer"}</span> : null}
          {w.moves.map((m) => (
            <span key={`${m.out}-${m.in}`} className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs">
              <span className="text-rose-300"><PlayerLink id={m.out} name={byId.get(m.out)?.name ?? ""} /></span>→<span className="text-emerald-300"><PlayerLink id={m.in} name={byId.get(m.in)?.name ?? ""} /></span>
              {editable ? (
                <button type="button" aria-label="Undo this transfer" onClick={() => setWeek(w.gw, (wp) => ({ ...wp, moves: wp.moves.filter((x) => !(x.out === m.out && x.in === m.in)) }))} className="ml-0.5 text-muted-foreground hover:text-foreground">
                  <Undo2 className="size-3" />
                </button>
              ) : null}
            </span>
          ))}
          {w.dropped ? <span className="text-xs text-amber-300">{w.dropped} planned transfer{w.dropped === 1 ? "" : "s"} no longer fit{w.dropped === 1 ? "s" : ""} (an earlier week changed)</span> : null}
        </div>
        {editable ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Chip</span>
            {[null, ...CHIPS.map((c) => c.key)].map((c) => {
              const on = (w.chip ?? null) === c;
              const ok = c == null || avail.includes(c) || on;
              return (
                <button
                  key={c ?? "none"}
                  type="button"
                  disabled={!ok}
                  onClick={() => setWeek(w.gw, (wp) => ({ ...wp, chip: c }))}
                  title={ok ? undefined : "Not available: already used, or planned for another week this half"}
                  className={`rounded-md border px-2 py-1 text-xs font-semibold ${on ? "border-violet-400/60 bg-violet-500/20 text-violet-800 dark:text-violet-200" : "border-border text-muted-foreground hover:text-foreground"} disabled:opacity-30`}
                >
                  {c ? chipLabel(c) : "None"}
                </button>
              );
            })}
          </div>
        ) : null}
        {w.chip === "freehit" ? <p className="mt-2 text-xs text-muted-foreground">• Free Hit: this squad is for GW{w.gw} only; GW{w.gw + 1} starts from the squad before it</p> : null}
      </div>

      <SquadPitch gk={byPos("GK")} def={byPos("DEF")} mid={byPos("MID")} fwd={byPos("FWD")} bench={lineup.bench.filter((id) => byId.has(id)).map(toSP)} opponents={data.opp[w.gw] ?? {}} onPick={editable ? setPicking : undefined} gw={w.gw} chip={w.chip} hits={w.hits} />

      {/* footer actions */}
      <div className="flex flex-wrap items-center gap-2">
        {wi < weeks.length - 1 ? (
          <button type="button" onClick={() => setWi(wi + 1)} className="press rounded-md bg-grad glow px-4 py-2 text-sm font-bold">
            Next week: GW{weeks[wi + 1].gw} ({nextFt} free transfer{nextFt === 1 ? "" : "s"})
          </button>
        ) : null}
        {editable ? (
          <>
            {optimizerPlan ? (
              <button type="button" onClick={() => setPlan(optimizerPlan)} className="rounded-md border border-border px-3 py-2 text-sm text-muted-foreground hover:text-foreground">
                Start from the optimizer&apos;s plan
              </button>
            ) : null}
            <button type="button" onClick={() => setWeek(w.gw, () => ({ moves: [] }))} className="rounded-md border border-border px-3 py-2 text-sm text-muted-foreground hover:text-foreground">
              Clear GW{w.gw}
            </button>
            <button type="button" onClick={() => { if (confirm("Clear every week of your plan?")) setPlan({ base: data.gws[0], weeks: {} }); }} className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-2 text-sm text-muted-foreground hover:text-foreground">
              <RotateCcw className="size-3.5" /> Reset plan
            </button>
            <span className="text-xs text-muted-foreground">
              {save === "saving" ? "Saving…" : save === "saved" ? "Saved to your account" : save === "error" ? "Couldn't save (database migration 0019 needed)" : ""}
            </span>
          </>
        ) : null}
      </div>

      {picking != null && editable ? (
        <Picker
          w={w}
          outId={picking}
          data={data}
          byId={byId}
          onClose={() => setPicking(null)}
          onPick={(inId) => {
            setWeek(w.gw, (wp) => ({ ...wp, moves: addMove(wp.moves, picking, inId) }));
            setPicking(null);
          }}
        />
      ) : null}
    </div>
  );
}

function Stat({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className={`rounded-2xl border px-3 py-2.5 ${warn ? "border-rose-500/50 bg-rose-500/10" : "border-border bg-card"}`}>
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div>
      {sub ? <div className="text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

/** Replacement list for the player being sold: same position, sorted by projected points to the end of the plan. */
function Picker({ w, outId, data, byId, onClose, onPick }: {
  w: WeekState; outId: number; data: PlanData; byId: Map<number, PPlayer>; onClose: () => void; onPick: (id: number) => void;
}) {
  const o = byId.get(outId)!;
  const [q, setQ] = React.useState("");
  const [club, setClub] = React.useState("");
  const [onlyAfford, setOnlyAfford] = React.useState(true);
  const all = React.useMemo(() => candidates(w, outId, data, byId), [w, outId, data, byId]);
  const clubs = [...new Set(all.map((c) => c.p.team))].sort();
  const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const list = all
    .filter((c) => (!onlyAfford || c.affordable) && (!club || c.p.team === club) && (!q || fold(c.p.name).includes(fold(q))))
    .sort((a, b) => xpRest(b.p, w.gi) - xpRest(a.p, w.gi))
    .slice(0, 60);
  const sale = data.start.squad.includes(outId) && data.start.sell[String(outId)] != null ? data.start.sell[String(outId)] : o.price;

  React.useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:px-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={`Replace ${o.name}`} className="rise flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-border bg-card shadow-2xl sm:rounded-2xl">
        <div className="flex items-start gap-3 border-b border-border px-4 py-3">
          <div className="flex-1">
            <div className="font-semibold">Sell <PlayerLink id={o.id} name={o.name} /> <span className="text-muted-foreground">({o.team}, {o.pos})</span></div>
            <div className="text-xs text-muted-foreground">
              Sells for {money(sale)} · bank {money(w.bank)} · you can spend up to {money(w.bank + sale)} · GW{w.gw}
            </div>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
          <div className="flex flex-1 items-center gap-2 rounded-md border border-border px-2">
            <Search className="size-4 text-muted-foreground" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a name" className="h-9 flex-1 bg-transparent text-base outline-none sm:text-sm" />
          </div>
          <select value={club} onChange={(e) => setClub(e.target.value)} className="h-9 rounded-md border border-border bg-card px-2 text-sm">
            <option value="">All clubs</option>
            {clubs.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input type="checkbox" checked={onlyAfford} onChange={(e) => setOnlyAfford(e.target.checked)} /> Affordable only
          </label>
        </div>
        <div className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-3 px-4 pt-2 text-[10px] uppercase tracking-wide text-muted-foreground">
          <span>Player · next fixture</span><span className="text-right">Price</span><span className="text-right">GW{w.gw}</span><span className="text-right">To GW{data.gws.at(-1)}</span>
        </div>
        <ul className="flex-1 overflow-y-auto px-2 pb-2">
          {list.map(({ p, affordable }) => (
            <li key={p.id}>
              <button
                type="button"
                disabled={!affordable}
                onClick={() => onPick(p.id)}
                className="grid w-full grid-cols-[1fr_auto_auto_auto] items-center gap-x-3 rounded-lg px-2 py-2 text-left text-sm hover:bg-accent disabled:opacity-60"
              >
                <span className="min-w-0">
                  <span className="font-semibold">{p.name}</span> <span className="text-xs text-muted-foreground">{p.team}</span>
                  <span className="block truncate text-xs text-muted-foreground">{data.opp[w.gw]?.[p.team] ?? "no game"}{p.status !== "a" ? " · flagged" : ""}</span>
                </span>
                <span className="text-right tabular-nums">{money(p.price)}</span>
                <span className="text-right tabular-nums">{(p.xp[w.gi] ?? 0).toFixed(1)}</span>
                <span className="text-right font-semibold tabular-nums">{xpRest(p, w.gi).toFixed(1)}</span>
              </button>
            </li>
          ))}
          {list.length === 0 ? <li className="px-2 py-4 text-sm text-muted-foreground">No one matches. Try All clubs or untick Affordable only.</li> : null}
        </ul>
        <p className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          • Same position only; max 3 per club; your own players sell at FPL&apos;s selling price, others at today&apos;s price (price changes aren&apos;t predicted)
        </p>
      </div>
    </div>
  );
}
