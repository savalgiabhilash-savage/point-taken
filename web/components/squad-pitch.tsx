"use client";

import { PlayerLink } from "@/components/player-link";
import * as React from "react";
import type { Position } from "@/lib/supabase";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { PlayerInfo } from "@/components/player-info";
import { LiveBadge, LiveTotal } from "@/components/live-gw";
import { pitchTotal, totalNote } from "@/lib/pitch-total";

export type SquadPlayer = {
  fpl_id: number;
  web_name: string;
  position: Position | null;
  team_short: string;
  now_cost: number | null;
  status: string | null;
  is_captain: boolean;
  is_vice_captain: boolean;
  xp_next: number | null;
  xp_horizon?: number | null; // projected pts over the plan horizon (optimizer only)
  note?: string | null; // short "why this player" note (optimizer only)
  why?: string[]; // page-specific reasons shown first in the "i" pop-up
  ownership?: number | null; // % owned — under 10% gets a differential badge
  isNew?: boolean; // Planner / plan weeks: bought this week (green IN badge)
  risk?: string | null; // benching-risk line (lib/bench-risk.ts): amber R tag + first pop-up line
  lineupOut?: string | null; // left out of his predicted XI (lib/lineup-status.ts): red NOT IN XI tag + pop-up line
};

const DIFFERENTIAL_OWNERSHIP = 10;

const STATUS_LABEL: Record<string, string> = {
  a: "Available",
  d: "Doubtful",
  i: "Injured",
  s: "Suspended",
  u: "Unavailable",
  n: "Not in squad",
};

function xpChip(v: number | null): string {
  if (v == null) return "bg-muted text-muted-foreground";
  if (v >= 6) return "bg-emerald-600 text-white";
  if (v >= 4.5) return "bg-emerald-500 text-emerald-950";
  if (v >= 3) return "bg-emerald-300 text-emerald-950";
  if (v >= 1.5) return "bg-emerald-100 text-emerald-950";
  return "bg-zinc-200 text-zinc-700";
}

// "Why this pick" bullets for the pop-up: the page's own reasons plus what this card shows.
function cardWhy(p: SquadPlayer): string[] {
  // At most 3, most important first. The summary above them already gives points, range and start chance, and the
  // card itself shows the armband and FPL status, so those aren't repeated here.
  const out = [...(p.lineupOut ? [p.lineupOut] : []), ...(p.risk ? [p.risk] : []), ...(p.note ? [p.note] : []), ...(p.why ?? [])];
  if (p.xp_horizon != null) out.push(`${p.xp_horizon.toFixed(1)} pts projected over the plan`);
  return out.slice(0, 3);
}

// Club shirts need FPL's club code; cards only carry the short name, so read the list once per page load.
let codes: Promise<Record<string, number>> | null = null;
function useClubCodes(): Record<string, number> {
  const [map, setMap] = React.useState<Record<string, number>>({});
  React.useEffect(() => {
    let on = true, tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      codes ??= Promise.resolve(createBrowserSupabase().from("teams").select("short_name, code")).then(({ data }) => {
        if (!data?.length) throw new Error("no clubs");
        return Object.fromEntries(data.map((t) => [t.short_name as string, t.code as number]));
      });
      // A dropped connection must not leave the pitch without shirts: try again a few times.
      codes.then((m) => on && setMap(m)).catch(() => {
        codes = null;
        if (on && ++tries < 5) timer = setTimeout(load, 2000 * tries);
      });
    };
    load();
    return () => { on = false; clearTimeout(timer); };
  }, []);
  return map;
}

// Name bar colour, like the FPL app: white = available, amber = doubtful, red = out.
const NAME_BAR: Record<string, string> = { d: "bg-amber-300 text-zinc-950", i: "bg-red-600 text-white", s: "bg-red-600 text-white", u: "bg-zinc-400 text-zinc-950", n: "bg-zinc-400 text-zinc-950" };

type Shared = { opponents?: Record<string, string>; liveGw?: number; nextGw?: number; onPick?: (id: number) => void; codes: Record<string, number> };

// One player: shirt with price and club, then name, opponent and points bars. Every card is the same size (~80px tall on
// a phone), so the XI and bench fit one screen. Tapping it opens the full player page; the "i" explains the pick.
function PlayerCard({ p, opponents, liveGw, nextGw, onPick, codes }: Shared & { p: SquadPlayer }) {
  const opp = opponents ? (opponents[p.team_short] ?? null) : undefined;
  const price = p.now_cost == null ? null : (p.now_cost / 10).toFixed(1);
  const code = codes[p.team_short];
  const shirt = (px: number) => `https://fantasy.premierleague.com/dist/img/shirts/standard/shirt_${code}${p.position === "GK" ? "_1" : ""}-${px}.webp`;
  const status = STATUS_LABEL[p.status ?? "a"] ?? STATUS_LABEL.a;
  const tag = "rounded-sm px-0.5 text-[8px] font-bold leading-[11px] text-white";
  return (
    // Outer wrapper is NOT clipped, so the corner badges can sit on the card edge.
    <div data-tour="player" className="group/card relative w-[calc((100%-1rem)/5)] max-w-[76px] sm:max-w-[104px]">
      <div className={`w-full overflow-hidden rounded-md text-center shadow-md transition-transform hover:scale-[1.04] ${p.isNew ? "ring-2 ring-emerald-300" : ""}`}>
        <PlayerLink id={p.fpl_id} name={p.web_name} className="block">
        <div className="relative h-[40px] overflow-hidden bg-emerald-950/45 sm:h-[62px]">
          <div className="text-[9px] font-semibold leading-[11px] text-white sm:text-[11px] sm:leading-[15px]">{price == null ? "\u00a0" : `£${price}`}</div>
          {code ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shirt(66)} srcSet={`${shirt(66)} 1x, ${shirt(110)} 2x`} alt="" className="mx-auto h-[36px] w-auto sm:h-[56px]" />
          ) : null}
          <span className="absolute bottom-0.5 left-0.5 text-[8px] font-bold leading-none text-white sm:text-[10px]">{p.team_short}</span>
          <span className="absolute bottom-0.5 right-0.5 flex flex-col items-end gap-px">
            {p.lineupOut ? <span className={`${tag} bg-red-600`} title={p.lineupOut} aria-label={p.lineupOut}>NOT IN XI</span> : null}
            {p.risk ? <span className={`${tag} bg-amber-500 text-zinc-950`} title={p.risk} aria-label={p.risk}>RISK</span> : null}
            {p.isNew ? <span className={`${tag} bg-emerald-600`} title="Bought this week">NEW</span> : null}
            {p.ownership != null && p.ownership < DIFFERENTIAL_OWNERSHIP ? <span className={`${tag} bg-violet-600`} title={`Differential: ${p.ownership.toFixed(1)}% owned`}>LOW-OWNED</span> : null}
          </span>
        </div>
        <div className={`truncate px-0.5 text-[11px] font-semibold leading-[15px] sm:text-xs sm:leading-5 ${NAME_BAR[p.status ?? "a"] ?? "bg-white text-zinc-900"}`} title={`${p.web_name}: ${status}`}>
          {p.web_name}
          {p.status && p.status !== "a" ? <span className="sr-only"> ({status})</span> : null}
        </div>
        {opp !== undefined && (
          <div className="truncate bg-zinc-200 px-0.5 text-[9px] font-medium leading-[13px] text-zinc-800 sm:text-[11px] sm:leading-[17px]" title={opp ?? "No game this gameweek"}>
            {opp?.replace(/^v /, "") ?? "no game"}
          </div>
        )}
        {/* My Team: points scored and points projected side by side; elsewhere just the projection. */}
        <div className={`grid text-[11px] font-bold leading-4 tabular-nums sm:text-xs sm:leading-5 ${liveGw != null ? "grid-cols-2" : ""}`}>
          {liveGw != null ? <LiveBadge playerId={p.fpl_id} gw={liveGw} /> : null}
          <span className={xpChip(p.xp_next)} title={nextGw != null ? `Projected GW${nextGw}` : "Projected points"}>{p.xp_next == null ? "—" : p.xp_next.toFixed(1)}</span>
        </div>
        </PlayerLink>
        {onPick ? (
          <button type="button" onClick={() => onPick(p.fpl_id)} aria-label={`Sell ${p.web_name}`} className="block w-full cursor-pointer bg-zinc-800 text-[10px] font-bold leading-4 text-rose-200 hover:bg-rose-700 hover:text-white">
            Sell
          </button>
        ) : null}
      </div>

      {(p.is_captain || p.is_vice_captain) && (
        <span
          className={`absolute -right-1 -top-1 z-10 flex size-[18px] items-center justify-center rounded-full text-[10px] font-bold text-white ring-1 ring-white ${p.is_captain ? "bg-zinc-900" : "bg-zinc-500"}`}
          title={p.is_captain ? "Captain" : "Vice-captain"}
        >
          {p.is_captain ? "C" : "V"}
        </span>
      )}
      {/* "i": click for the full factor-by-factor reasoning (works on tap and keyboard too). */}
      <div className="absolute -left-1 -top-1 z-10">
        <PlayerInfo
          playerId={p.fpl_id}
          name={p.web_name}
          why={cardWhy(p)}
          className="relative flex size-[18px] cursor-pointer items-center justify-center rounded-full bg-zinc-900/80 font-sans text-[10px] font-bold italic leading-none text-white ring-1 ring-white before:absolute before:-inset-2 before:content-[''] hover:bg-emerald-600"
        />
      </div>
    </div>
  );
}

// opponents: { teamShort: "v BOU (H)" | "v AVL (A)" } for the GW shown (lib/fixtures.ts); omitted = no opponent line.
function Row({ players, ...shared }: Shared & { players: SquadPlayer[] }) {
  return (
    <div className="relative flex justify-center gap-1 sm:gap-3">
      {players.map((p) => <PlayerCard key={p.fpl_id} p={p} {...shared} />)}
    </div>
  );
}

// Pitch markings seen from behind the goal, stretched to the pitch's size.
function Markings() {
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full" fill="none" stroke="white" strokeOpacity="0.45" aria-hidden>
      <g vectorEffect="non-scaling-stroke" strokeWidth="0.5">
        <path d="M10 2 H90 L106 100 M10 2 L-6 100" />
        <path d="M28 2 L23 18 H77 L72 2" />
        <path d="M40 2 L38.5 8 H61.5 L60 2" />
        <path d="M0 62 H100" />
        <ellipse cx="50" cy="62" rx="18" ry="10" />
      </g>
    </svg>
  );
}

export function SquadPitch({
  gk,
  def,
  mid,
  fwd,
  bench,
  opponents,
  liveGw,
  onPick,
  gw,
  chip,
  hits,
}: {
  gk: SquadPlayer[];
  def: SquadPlayer[];
  mid: SquadPlayer[];
  fwd: SquadPlayer[];
  bench: SquadPlayer[];
  opponents?: Record<string, string>; // each club's opponent(s) in the GW this pitch shows
  liveGw?: number; // My Team: the GW of this squad, for live points (needs LiveProvider)
  onPick?: (id: number) => void; // Planner: a Sell button on each card
  gw?: number | null; // the GW the projections are for, named in the total
  chip?: string | null; // FPL code of the chip played that GW: bboost and 3xc change the total
  hits?: number; // extra transfers paid for that GW (-4 each)
}) {
  const shared = { opponents, liveGw, nextGw: gw ?? undefined, onPick, codes: useClubCodes() };
  const xi = [...gk, ...def, ...mid, ...fwd];
  return (
    <div className="overflow-hidden rounded-2xl border border-emerald-900/20 shadow-inner">
      {/* Team totals, in the same colours as the points bars on the cards: dark = scored, green = projected. */}
      <div data-tour="pitch-total" className={`grid bg-emerald-950 text-center ${liveGw != null ? "grid-cols-2" : ""}`}>
        {liveGw != null ? <LiveTotal gw={liveGw} /> : null}
        <div className="bg-emerald-500 px-2 py-1 text-emerald-950" title="Projected points for this team">
          <div className="text-[11px] font-semibold leading-4">{gw != null ? `GW${gw} projected` : "Projected"}</div>
          <div className="font-display text-2xl leading-7 tabular-nums">{pitchTotal(xi, bench, chip, hits).toFixed(1)}</div>
          <div className="text-[10px] font-medium leading-3">{totalNote(chip, hits)}</div>
        </div>
      </div>
      {/* pitch */}
      <div className="relative" style={{ background: "repeating-linear-gradient(180deg, oklch(0.6 0.15 150) 0 44px, oklch(0.57 0.15 150) 44px 88px)" }}>
        <Markings />
        <div className="flex flex-col gap-1.5 px-2 py-2.5 sm:gap-4 sm:p-5">
          <Row players={gk} {...shared} />
          <Row players={def} {...shared} />
          <Row players={mid} {...shared} />
          <Row players={fwd} {...shared} />
        </div>
      </div>

      {/* bench, in order */}
      <div className="bg-emerald-950 px-2 pb-2.5 pt-1 sm:px-5 sm:pb-4">
        <div className="mb-1.5 text-center text-[10px] font-semibold uppercase leading-3 tracking-wide text-white/80">Bench</div>
        <Row players={bench} {...shared} />
      </div>
    </div>
  );
}

