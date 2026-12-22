"use client";

import * as React from "react";
import { SquadPitch, type SquadPlayer } from "@/components/squad-pitch";
import type { BestSquadPlayer, GwPrediction, Position } from "@/lib/supabase";
import type { FreeHitTeam } from "@/lib/free-hit";

type Variant = "freehit" | "capped" | "uncapped";

const toSP = (p: BestSquadPlayer, status: string, mine: boolean): SquadPlayer => ({
  fpl_id: p.fpl_id,
  web_name: p.web_name,
  position: p.position,
  team_short: p.team_short,
  now_cost: p.now_cost,
  status,
  is_captain: p.is_captain,
  is_vice_captain: false,
  xp_next: p.xpn,
  why: mine
    ? [p.is_start ? "Starts in your Free Hit team" : "On the bench of your Free Hit team"]
    : [p.is_start ? "In the best XI for this gameweek" : "On the bench of the best squad for this gameweek"],
});

const TABS: { key: Variant; label: string; sub: string }[] = [
  { key: "freehit", label: "Your Free Hit", sub: "the team to enter this week, the same as on Transfers" },
  { key: "capped", label: "£100m cap", sub: "the best team you could actually build" },
  { key: "uncapped", label: "No cap", sub: "the best team if money were no object" },
];

export function BestSquadTabs({
  capped,
  uncapped,
  opponents,
  statuses = {},
  freeHit = null,
  freeHitNote = null,
}: {
  capped: GwPrediction | null;
  uncapped: GwPrediction | null;
  opponents?: Record<string, string>; // each club's opponent(s) that GW (lib/fixtures.ts)
  statuses?: Record<number, string>; // FPL availability flag per player
  freeHit?: FreeHitTeam | null; // signed-in user with an active Free Hit this GW: shown first
  freeHitNote?: string | null; // how it differs from the £100m team, and why
}) {
  const [variant, setVariant] = React.useState<Variant>(freeHit ? "freehit" : "capped");
  const mine = variant === "freehit" ? freeHit : null;
  const pred = variant === "uncapped" ? uncapped : capped;
  const tabs = TABS.filter((t) => t.key !== "freehit" || freeHit);
  const active = TABS.find((t) => t.key === variant)!;

  const squad = mine?.squad ?? pred?.squad ?? [];
  const predicted = mine?.predicted ?? pred?.predicted_pts;
  const card = (p: BestSquadPlayer) => toSP(p, statuses[p.fpl_id] ?? "a", !!mine);
  const starters = squad.filter((p) => p.is_start);
  const bench = squad.filter((p) => !p.is_start);
  const byPos = (pos: Position) => starters.filter((p) => p.position === pos).map(card);
  const cost = squad.reduce((s, p) => s + p.now_cost, 0) / 10;
  const captain = squad.find((p) => p.is_captain);

  return (
    <div>
      {/* sub-tabs */}
      <div className="inline-flex rounded-lg border border-border/60 bg-card p-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setVariant(t.key)}
            className={
              variant === t.key
                ? "rounded-md bg-grad px-3 py-1.5 text-sm font-semibold"
                : "rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            }
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{active.sub}.</p>
      {freeHitNote && variant !== "uncapped" ? <p className="mt-1 text-sm">{freeHitNote}</p> : null}

      {squad.length === 0 ? (
        <p className="mt-6 rounded-lg border border-border/60 bg-card px-4 py-6 text-sm text-muted-foreground">
          No best XI yet — run the predictions pipeline (needs migration 0003).
        </p>
      ) : (
        <>
          <div data-tour="best" className="mt-5 grid grid-cols-[1fr_1fr_1.4fr] gap-2 sm:grid-cols-3 sm:gap-3">
            {[
              { label: "Predicted pts", value: predicted?.toFixed(1) ?? "—" },
              { label: "Squad cost", value: `£${cost.toFixed(1)}m` },
              { label: "Captain", value: captain?.web_name ?? "—" },
            ].map((s) => (
              <div key={s.label} className="rounded-2xl border border-border bg-card px-3 py-3 sm:px-4">
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{s.label}</div>
                <div className={`mt-1 font-display tabular-nums sm:text-3xl ${s.value.length > 9 ? "text-sm" : "text-base"}`}>{s.value}</div>
              </div>
            ))}
          </div>

          <div className="mt-6">
            <SquadPitch
              gk={byPos("GK")}
              def={byPos("DEF")}
              mid={byPos("MID")}
              fwd={byPos("FWD")}
              bench={bench.map(card)}
              opponents={opponents}
              gw={pred?.gw}
            />
          </div>
        </>
      )}
    </div>
  );
}
