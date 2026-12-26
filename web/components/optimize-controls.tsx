"use client";

import { Notes } from "@/components/notes";
import * as React from "react";
import { useRouter } from "next/navigation";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { toast } from "@/components/toast";
import { Loader2, X } from "lucide-react";
import { RECOMMENDED_HORIZON, furthestSkill, replayFor } from "@/lib/horizon";
import { RiskSwitch } from "@/components/play-style";
import { styleLabel, type Dials, type Style } from "@/lib/play-style";
import { LockBan, type Pinned } from "@/components/lock-ban";
import { chipWarning, type ChipVerdictInput } from "@/lib/chips";

// Horizon slider (1..gameweeks left) + "Optimize my squad" button. The optimizer is a Python MILP
// that runs on GitHub Actions (it can't run in a serverless function), so this fires a cloud run for
// the user's current squad at the chosen horizon, then polls optimizer_runs until a fresh plan lands.
export function OptimizeControls({
  initialHorizon,
  maxHorizon,
  userId,
  lastComputedAt,
  style = "balanced",
  customStyle = null,
  lock = [],
  ban = [],
  chips = [],
  activeChip = null,
  skipChip = null,
  chipPlan = [],
  nextGw = null,
}: {
  initialHorizon: number;
  maxHorizon: number;
  userId: string;
  lastComputedAt: string | null;
  style?: Style;
  customStyle?: Dials | null;
  lock?: Pinned[];
  ban?: Pinned[];
  chips?: string[]; // chips still available (user_team_state.chips_available)
  activeChip?: string | null; // chip already activated in FPL for nextGw (profiles.active_chip, migration 0039)
  skipChip?: string | null; // "Not this week" for nextGw (user_metadata.chip_skip)
  chipPlan?: ChipVerdictInput[]; // the saved plan's chips (transfers.chips), to warn when a chip goes against it
  nextGw?: number | null;
}) {
  const router = useRouter();
  const cap = Math.max(1, Math.min(maxHorizon || 5, 38));
  const [horizon, setHorizon] = React.useState(Math.max(1, Math.min(initialHorizon || 5, cap)));
  const [busy, setBusy] = React.useState(false);
  const rec = Math.min(RECOMMENDED_HORIZON, cap);
  const r = replayFor(horizon);
  const [msg, setMsg] = React.useState<string | null>(null);

  // Poll optimizer_runs until a plan newer than the one on screen lands, then refresh the page. One poll at a
  // time, stopped when the component unmounts (leaving the page no longer polls or toasts elsewhere).
  const poll = React.useRef<ReturnType<typeof setInterval> | null>(null);
  React.useEffect(() => () => { if (poll.current) clearInterval(poll.current); }, []);
  const follow = () => {
    const sb = createBrowserSupabase();
    const startedAt = Date.now();
    if (poll.current) clearInterval(poll.current);
    const timer = setInterval(async () => {
      const { data: rows } = await sb
        .from("optimizer_runs")
        .select("created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1);
      const latest = rows?.[0]?.created_at ?? null;
      if (latest && latest !== lastComputedAt) {
        clearInterval(timer);
        setMsg("Done — updating the plan…");
        toast("New plan ready", "success", "optimize");
        router.refresh();
        setBusy(false);
      } else if (Date.now() - startedAt > 240_000) {
        clearInterval(timer);
        setMsg("Still running — reload the page in a moment to see the updated plan.");
        toast("Still running — reload in a moment for the new plan", "error", "optimize");
        setBusy(false);
      }
    }, 8_000);
    poll.current = timer;
  };

  const optimize = async () => {
    setBusy(true);
    setMsg(`Optimizing your current squad over the next ${horizon} gameweek${horizon === 1 ? "" : "s"} — runs in the cloud, ~1–2 min.`);
    toast(`Optimizing over ${horizon} GW${horizon === 1 ? "" : "s"} · ~1–2 min`, "loading", "optimize");
    try {
      const res = await fetch("/api/optimize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ horizon }),
      });
      const data = await res.json();
      if (res.status === 409) {
        // A paid run is already under way (PT-12): keep following it instead of charging again.
        setMsg(data.error);
        follow();
        return;
      }
      if (!res.ok) {
        setMsg(data.error ?? "Couldn't start the optimization.");
        toast(data.error ?? "Couldn't start the optimization", "error", "optimize");
        setBusy(false);
        return;
      }
      follow();
    } catch {
      setMsg("Couldn't start the optimization — please retry.");
      toast("Couldn't start the optimization — please retry", "error", "optimize");
      setBusy(false);
    }
  };

  return (
    <div data-tour="plan-controls" className="mt-5 rounded-2xl border border-border bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Style</span>
        <RiskSwitch
          value={style}
          custom={customStyle}
          disabled={busy}
          onChanged={(r) => {
            setBusy(true);
            setMsg(`Re-planning as ${styleLabel(r)} — runs in the cloud, ~1–2 min.`);
            toast(`Re-planning as ${styleLabel(r)} · ~1–2 min`, "loading", "optimize");
            follow();
          }}
        />
      </div>
      {nextGw != null ? (
        <ChipPlayed
          gw={nextGw}
          chips={chips}
          value={activeChip}
          skip={skipChip}
          plan={chipPlan}
          disabled={busy}
          onChanged={(label, skipped) => {
            setBusy(true);
            setMsg(`Re-planning ${skipped ? `without ${skipped} in GW${nextGw}` : label ? `with ${label} active in GW${nextGw}` : "without a chip this GW"} — runs in the cloud, ~1–2 min.`);
            toast("Re-planning · ~1–2 min", "loading", "optimize");
            follow();
          }}
        />
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Plan horizon</span>
        <div className="flex flex-1 items-center gap-3">
          <input
            type="range"
            min={1}
            max={cap}
            value={horizon}
            onChange={(e) => setHorizon(Number(e.target.value))}
            disabled={busy}
            className="h-1.5 min-w-[140px] flex-1 cursor-pointer accent-emerald-500 disabled:opacity-60"
            aria-label="Number of upcoming gameweeks to plan over"
          />
          <span className="w-24 shrink-0 text-sm font-semibold tabular-nums">
            {horizon} GW{horizon === 1 ? "" : "s"}
          </span>
        </div>
        <button
          onClick={optimize}
          disabled={busy}
          className="inline-flex h-11 items-center gap-2 press rounded-md bg-grad glow px-4 text-sm font-bold uppercase tracking-wide hover:brightness-110 disabled:opacity-60"
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {busy ? "Optimizing…" : "Optimize my squad"}
        </button>
      </div>
      <LockBan
        lock={lock}
        ban={ban}
        disabled={busy}
        onReplan={() => {
          setBusy(true);
          setMsg("Re-planning with your locks and bans — runs in the cloud, ~1–2 min.");
          follow();
        }}
      />
      {msg ? <p className="mt-1 text-xs text-amber-600 dark:text-amber-500">{msg}</p> : null}
      <div className="mt-3 rounded-lg border border-border/60 px-3 py-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span>
            Recommended horizon: <b className="text-emerald-400">{rec} GWs</b>
          </span>
          {horizon !== rec ? (
            <button
              type="button"
              onClick={() => setHorizon(rec)}
              disabled={busy}
              className="rounded-md border border-emerald-500/40 px-2 py-0.5 text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-60"
            >
              Use {rec}
            </button>
          ) : null}
        </div>
        <Notes label={`Why ${rec}`} className="mt-1"><ul>
          <li>• The horizon is how many gameweeks to plan over: 1 to {cap}, the gameweeks left with projections</li>
          <li>• Scored the most actual points when replayed over three past seasons with chips ({r.best.toLocaleString()} pts)</li>
          <li>
            • At {horizon} GW{horizon === 1 ? "" : "s"}: the furthest week&apos;s projections are {Math.round(furthestSkill(horizon) * 100)}% as
            accurate as next week&apos;s; replay {r.pts.toLocaleString()} pts{r.h !== horizon ? ` (tested at ${r.h})` : ""}
          </li>
          <li>• Beat 12 GWs in all three seasons; shorter plans miss fixture swings, longer ones lean on less certain weeks</li>
          <li>• Accuracy fades slowly with distance: about 85% at 8 GWs, 80% at 18</li>
          <li>• Each week counts 10% less than the one before, and only this week&apos;s moves are made; the plan is redone every week</li>
        </ul></Notes>
      </div>
    </div>
  );
}

const CHIP_NAMES: [string, string][] = [
  ["freehit", "Free Hit"],
  ["wildcard", "Wildcard"],
  ["bboost", "Bench Boost"],
  ["3xc", "Triple Captain"],
];

// "Chip for this GW": the user's own choice of chip, planned here and made in FPL just before the deadline (FPL's public
// data only shows a chip after it). Tap it again to take it off. The plan is built around it (pitch, captain, bench, transfers from next GW).
function ChipPlayed({
  gw,
  chips,
  value,
  skip,
  plan,
  disabled,
  onChanged,
}: {
  gw: number;
  chips: string[];
  value: string | null;
  skip: string | null;
  plan: ChipVerdictInput[];
  disabled: boolean;
  onChanged: (label: string | null, skipped?: string) => void;
}) {
  const [cur, setCur] = React.useState<string | null>(value);
  const [err, setErr] = React.useState<string | null>(null);
  const [ask, setAsk] = React.useState<{ chip: string; why: string } | null>(null); // tapped, but the plan advises against it
  const nameOf = (k: string | null) => CHIP_NAMES.find(([c]) => c === k)?.[1] ?? "";
  const options = CHIP_NAMES.filter(([k]) => chips.includes(k) || k === cur);
  const save = async (chip: string | null) => {
    setAsk(null);
    if (chip === cur) return;
    setErr(null);
    const res = await fetch("/api/active-chip", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chip }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) {
      setErr(data.error ?? "Couldn't save — please retry.");
      return;
    }
    setCur(chip);
    onChanged(CHIP_NAMES.find(([k]) => k === chip)?.[1] ?? null);
  };
  // The plan's view comes first: a chip it advises against is only saved once the user confirms.
  const pick = (chip: string | null) => {
    const why = chip && chip !== cur ? chipWarning(plan, nameOf(chip), gw) : null;
    if (chip && why) setAsk({ chip, why });
    else save(chip);
  };
  // "Not this week": the plan's chip for this GW stays in hand; the plan looks at later weeks instead.
  const codeOf = (name: string) => CHIP_NAMES.find(([, n]) => n === name)?.[0] ?? null;
  const planNow = plan.find((c) => c.play_now && c.gw === gw);
  const planCode = planNow ? codeOf(planNow.chip) : null;
  const [skipped, setSkipped] = React.useState<string | null>(skip);
  const saveSkip = async (chip: string | null) => {
    setErr(null);
    const res = await fetch("/api/chip-skip", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chip }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) {
      setErr(data.error ?? "Couldn't save — please retry.");
      return;
    }
    const name = nameOf(chip ?? skipped);
    setSkipped(chip);
    onChanged(null, chip ? name : undefined);
  };
  // Already chosen (and the saved plan is built around it): keep saying so while its numbers are against it.
  const active = cur && cur === value && !disabled ? chipWarning(plan.filter((c) => c.play_now), nameOf(cur), gw, true) : null;
  if (!options.length) return null;
  return (
    <div id="chip" className="mt-3 scroll-mt-32">
      {!cur && !skipped ? (
        <p className="mb-2 text-sm">
          <span className="text-muted-foreground">The plan&apos;s chip call for GW{gw}: </span>
          <b>{planNow ? `play ${planNow.chip}` : "no chip"}</b>
          <span className="text-muted-foreground">. It&apos;s already in the plan, so you don&apos;t need to tap anything below.</span>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Plan around a different chip (optional)</span>
        <div className="flex flex-wrap gap-1.5">
          {[[null, "None"] as [string | null, string], ...options].map(([k, label]) => (
            <button
              key={label}
              type="button"
              disabled={disabled}
              aria-pressed={cur === k}
              onClick={() => pick(k === cur ? null : k)}
              className={`rounded-full border px-3 py-1 text-xs disabled:opacity-60 ${
                cur === k ? "border-emerald-500 bg-emerald-500/15 text-emerald-300" : "border-border hover:bg-muted"
              }`}
            >
              {label}{k && cur === k ? <X className="ml-1 inline size-3.5 align-[-2px]" aria-label="(tap to take it off)" /> : null}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {cur ? `Your plan is built around ${nameOf(cur)}. Tap it again to take it off.` : "Only for a chip the plan didn't pick, or one you've already played in FPL. This doesn't play anything in FPL."}
      </p>
      {!cur && skipped ? (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>You chose not to play {nameOf(skipped)} in GW{gw}. The plan keeps it for a later week.</span>
          <button type="button" disabled={disabled} onClick={() => saveSkip(null)} className="min-h-9 rounded-md border border-border px-3 text-xs hover:bg-muted disabled:opacity-60">
            Undo
          </button>
        </p>
      ) : !cur && planCode ? (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>Don&apos;t want {planNow!.chip} yet?</span>
          <button type="button" disabled={disabled} onClick={() => saveSkip(planCode)} className="min-h-9 rounded-md border border-border px-3 text-xs hover:bg-muted disabled:opacity-60">
            Not this week
          </button>
        </p>
      ) : null}
      {ask ? (
        <div role="alert" className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm">
          <p className="font-medium text-amber-800 dark:text-amber-200">The plan says don&apos;t play {nameOf(ask.chip)} in GW{gw}</p>
          <p className="mt-0.5 text-foreground">{ask.why}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" disabled={disabled} onClick={() => setAsk(null)} className="min-h-10 rounded-md border border-brand bg-brand-soft px-4 text-sm font-semibold text-foreground disabled:opacity-60">
              Don&apos;t play it
            </button>
            <button type="button" disabled={disabled} onClick={() => save(ask.chip)} className="min-h-10 rounded-md border border-border px-4 text-sm hover:bg-muted disabled:opacity-60">
              Plan around it anyway
            </button>
          </div>
        </div>
      ) : active ? (
        <p className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
          <b className="font-medium text-amber-800 dark:text-amber-200">{nameOf(cur)} is your choice, not the plan&apos;s.</b> {active}
        </p>
      ) : null}
      {err ? <p className="mt-1 text-xs text-amber-600 dark:text-amber-500">{err}</p> : null}
    </div>
  );
}
