"use client";

import { Notes } from "@/components/notes";
import { PlayerLink } from "@/components/player-link";
import * as React from "react";
import { PlayerInfo } from "@/components/player-info";
import { SquadPitch, type SquadPlayer } from "@/components/squad-pitch";
import type { Position } from "@/lib/supabase";
import { chipStatus, chipVerdict } from "@/lib/chips";
import { ChipCaseView, type Moves } from "@/components/chip-case";
import { firmness, type ChipCase, type ChipFixtures } from "@/lib/chip-case";

// Shapes written by worker/fpl_worker/optimize.py (_chip_plan -> transfers.chips[].options).
export type ChipCard = {
  fpl_id: number;
  web_name: string;
  position: Position | null;
  team_short: string;
  now_cost: number | null;
  xp: number;
  is_start?: boolean;
  is_captain?: boolean;
};
export type ChipOption = {
  gw: number;
  gain: number;
  captain?: ChipCard | null;
  bench?: ChipCard[];
  out?: ChipCard[];
  in?: ChipCard[];
  squad?: ChipCard[];
  counts?: number; // the gain as the plan counts it today (later weeks count for less)
  weeks?: number[]; // look ahead to GW38: the gameweeks a Wildcard here is judged over
  case?: ChipCase; // the numbers behind it (worker chip_case.py)
};
export type ChipEntry = {
  chip: string;
  gw: number;
  gain: number;
  detail: string;
  available: boolean;
  threshold?: number;
  half?: number;
  gw_type?: string;
  plan_gw?: number | null; // the week the chip schedule plays it (null = keep for later)
  play_now?: boolean;
  opens?: number; // next half's set: the gameweek it opens
  full?: boolean; // next half's set, checked in every week to GW38
  pending?: boolean; // next half's copy, not planned yet because this half's is still held
  options: ChipOption[];
};

const ORDER = ["Wildcard", "Free Hit", "Bench Boost", "Triple Captain"];
const STYLE: Record<string, string> = {
  "Triple Captain": "text-violet-400",
  "Bench Boost": "text-sky-400",
  Wildcard: "text-emerald-400",
  "Free Hit": "text-amber-400",
};

const signed = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)}`;

export function ChipStrategy({
  chips,
  next = [],
  ownership,
  opponentsByGw = {},
  fixtures = null,
  without = null,
  path = [],
  start,
}: {
  chips: ChipEntry[];
  next?: ChipEntry[]; // the GW20-38 set while still in GW1-19 (an early look)
  ownership: Record<number, number>;
  opponentsByGw?: Record<number, Record<string, string>>; // {gw: {teamShort: "v BOU"}} (lib/fixtures.ts)
  fixtures?: ChipFixtures | null;
  without?: Moves | null; // the transfers the plan would make without its chips
  path?: Moves;
  start?: { chip?: string; half?: string; gw?: string }; // opened from a link on another screen (lib/chip-brief.ts)
}) {
  const byChip = (a: ChipEntry, b: ChipEntry) => ORDER.indexOf(a.chip) - ORDER.indexOf(b.chip);
  const left = chips.filter((c) => c.available).sort(byChip);
  const used = chips.filter((c) => !c.available).sort(byChip);
  const later = [...next].sort(byChip);
  const key = (c: ChipEntry) => `${c.chip}-${c.half ?? 1}`;
  // Open on the chip to play this GW, else the next planned one, else the first you still hold.
  const rank = { now: 0, planned: 1, hold: 2, used: 3 } as const;
  const open = [...left, ...later];
  const linked = open.find((c) => c.chip === start?.chip && (!start.half || String(c.half ?? 1) === start.half));
  const first = linked ?? [...open].sort((a, b) => rank[chipStatus(a)] - rank[chipStatus(b)] || (a.plan_gw ?? 99) - (b.plan_gw ?? 99))[0];
  const [sel, setSel] = React.useState(first ? key(first) : "");
  const chip = open.find((c) => key(c) === sel) ?? first;
  const [gw, setGw] = React.useState<number>((linked && Number(start?.gw)) || (first?.gw ?? 0));
  const usedLine = used.length ? (
    <p className="text-sm text-muted-foreground">
      • Already used this half: {used.map((c) => c.chip).join(", ")}
      {later.length ? "" : `. You get a fresh set ${used[0].half === 2 ? "next season" : "from GW20"}`}
    </p>
  ) : null;
  if (!chip) return <div className="mt-6">{usedLine}</div>;
  const opt = chip.options.find((o) => o.gw === gw) ?? chip.options[0];
  const status = chipStatus(chip);
  const firm = chip.options.some((o) => o.case) && (chip.full || !chip.pending) ? firmness(chip) : null;
  const gws = [...new Set(Object.values(fixtures ?? {}).flatMap((f) => Object.keys(f).map(Number)))].sort((a, b) => a - b);

  const verdict = chipVerdict(chip);

  const picker = (list: ChipEntry[]) => (
    <div data-tour="chip-pick" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {list.map((c) => { const v = chipVerdict(c); return (
        <button
          key={key(c)}
          type="button"
          aria-pressed={key(c) === key(chip)}
          onClick={() => {
            setSel(key(c));
            setGw(c.gw); // jump to that chip's best week
          }}
          className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
            key(c) === key(chip) ? "border-emerald-500/50 bg-emerald-500/10" : "border-border/60 bg-card hover:border-border"
          }`}
        >
          <div className={`font-semibold ${STYLE[c.chip] ?? ""}`}>{c.chip}</div>
          <div className={`mt-0.5 text-sm font-medium ${chipStatus(c) === "now" ? "text-emerald-700 dark:text-emerald-300" : v.none ? "text-muted-foreground" : ""}`}>{v.call}</div>
          {v.week ? <div className="text-xs text-muted-foreground">{v.week.replace(/^./, (x) => x.toUpperCase())}</div> : null}
        </button>
      ); })}
    </div>
  );

  return (
    <div data-tour="chips" className="mt-6 space-y-5">
      {usedLine}
      {left.length ? picker(left) : null}
      {later.length ? (
        <div>
          <h2 className="font-display text-lg">Next set · from GW{later[0].opens ?? 20}</h2>
          <p className="mb-2 mt-0.5 text-xs text-muted-foreground">
            {later[0].full ? "Every week to GW38 checked. An early look: expect changes as fixtures and form move" : `An early look: only ${later[0].options.length} of its 19 gameweeks in view, so expect changes`}
          </p>
          {picker(later)}
        </div>
      ) : null}

      {/* the call */}
      <div data-tour="chip-call" className="rounded-2xl border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`font-display text-xl ${STYLE[chip.chip] ?? ""}`}>{chip.chip}</span>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
              status === "now"
                ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : status === "planned"
                  ? "border-sky-400/50 bg-sky-400/10 text-sky-700 dark:text-sky-300"
                  : "border-border text-muted-foreground"
            }`}
          >
            {verdict.call}
          </span>
          {verdict.week ? <span className="text-sm font-semibold tabular-nums">{verdict.week.replace(/^./, (x) => x.toUpperCase())}</span> : null}
          {chip.gw_type ? (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-semibold">{chip.gw_type === "DGW" ? "Double" : "Blank"} gameweek</span>
          ) : null}
        </div>
        <ul className="mt-1.5 space-y-0.5 text-sm">
          {firm ? <li>• {firm}</li> : null}
          {chip.pending ? <li>• You still hold this half&apos;s {chip.chip}; this one opens in GW{chip.opens}</li> : null}
          {(firm && status === "hold") || chip.full ? null : <li className="text-muted-foreground">• {chip.detail.replace(/^./, (x) => x.toUpperCase())}</li>}
        </ul>
        <Notes className="mt-1">
          • Planned together with your transfers: the moves around each chip week are re-picked for it. A lead under 1 projected
          point is called close and 2 or more clear, because projections aren&apos;t that precise
        </Notes>
      </div>

      {opt?.case ? (
        <ChipCaseView chip={chip} opt={opt} fixtures={fixtures} gws={gws} without={without} path={path} onWeek={setGw} />
      ) : (
        <div>
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">If you play it in…</div>
          <div className="flex flex-wrap gap-1.5">
            {chip.options.map((o) => (
              <button
                key={o.gw}
                type="button"
                onClick={() => setGw(o.gw)}
                className={`rounded-md border px-2.5 py-1 text-xs tabular-nums ${
                  o.gw === gw ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300" : "border-border/60 text-muted-foreground hover:text-foreground"
                }`}
              >
                GW{o.gw} · {signed(o.gain)}
              </button>
            ))}
          </div>
        </div>
      )}

      {opt && verdict.none ? (
        <details key={`${key(chip)}-${opt.gw}`}>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-brand">See what it would look like in GW{opt.gw} anyway</summary>
          <OptionView chip={chip.chip} opt={opt} ownership={ownership} opponents={opponentsByGw[opt.gw]} />
        </details>
      ) : opt ? <OptionView chip={chip.chip} opt={opt} ownership={ownership} opponents={opponentsByGw[opt.gw]} /> : null}
    </div>
  );
}

function OptionView({
  chip,
  opt,
  ownership,
  opponents,
}: {
  chip: string;
  opt: ChipOption;
  ownership: Record<number, number>;
  opponents?: Record<string, string>;
}) {
  const gain = `${signed(opt.gain)} pts`;
  if (chip === "Triple Captain") {
    const c = opt.captain;
    return (
      <Panel
        title={`Triple Captain in GW${opt.gw}`}
        bullets={[
          c ? `Captain: ${c.web_name} (${c.team_short}), projected ${c.xp.toFixed(1)} pts` : "No captain available",
          `Triple Captain adds his points a third time: ${gain}`,
          "Before the deadline: activate Triple Captain in the FPL app and keep him as captain",
          "Pick a vice-captain who is certain to start, in case he misses out",
        ]}
      >
        {c ? <CardList cards={[c]} ownership={ownership} why={() => [`Your captain in GW${opt.gw}: the highest projection in your XI`]} /> : null}
      </Panel>
    );
  }
  if (chip === "Bench Boost") {
    const bench = opt.bench ?? [];
    return (
      <Panel
        title={`Bench Boost in GW${opt.gw}`}
        bullets={[
          `Your 4 bench players would add ${gain}`,
          "Before the deadline: activate Bench Boost in the FPL app",
          "Check all 4 have a fixture that week and aren't flagged; swap out any who are",
          "Cheap bench players with good fixtures raise the gain; the Optimizer can plan transfers toward this week",
        ]}
      >
        <CardList cards={bench} ownership={ownership} why={(p) => [`On your bench in GW${opt.gw}: Bench Boost counts his ${p.xp.toFixed(1)} projected pts`]} />
      </Panel>
    );
  }
  // Wildcard / Free Hit: a new squad
  const outs = opt.out ?? [];
  const ins = opt.in ?? [];
  const squad = opt.squad ?? [];
  const toSP = (p: ChipCard): SquadPlayer => ({
    fpl_id: p.fpl_id,
    web_name: p.web_name,
    position: p.position,
    team_short: p.team_short,
    now_cost: p.now_cost,
    status: "a",
    is_captain: !!p.is_captain,
    is_vice_captain: false,
    xp_next: p.xp,
    ownership: ownership[p.fpl_id] ?? null,
    why: [`In the ${chip} squad for GW${opt.gw}`, p.is_start ? "Starts in that XI" : "On the bench"],
  });
  const starters = squad.filter((p) => p.is_start);
  const byPos = (pos: Position) => starters.filter((p) => p.position === pos).map(toSP);
  const bullets =
    chip === "Free Hit"
      ? [
          `A one-week squad for GW${opt.gw}: ${gain} vs your planned team that week`,
          `${outs.length} change${outs.length === 1 ? "" : "s"}, all free; your squad returns to normal the week after`,
          "Before the deadline: activate Free Hit, then make the transfers below",
          "Best used when many of your players blank or have tough fixtures",
        ]
      : [
          `Rebuild from GW${opt.gw}: ${gain} over your normal transfers ${opt.weeks ? `for the ${opt.weeks.length} gameweek${opt.weeks.length === 1 ? "" : "s"} from then` : "for the rest of the plan"} (including hits saved)`,
          `${outs.length} change${outs.length === 1 ? "" : "s"}, all free; the new squad is permanent`,
          "Before the deadline: activate Wildcard, then make the transfers below",
          "Budget uses your real selling prices, so the squad is affordable",
        ];
  return (
    <Panel title={`${chip} in GW${opt.gw}`} bullets={bullets}>
      {outs.length ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-rose-300">Out ({outs.length})</div>
            <CardList cards={outs} ownership={ownership} why={() => [`Sold for the ${chip} squad in GW${opt.gw}`]} />
          </div>
          <div>
            <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-emerald-300">In ({ins.length})</div>
            <CardList cards={ins} ownership={ownership} why={() => [`Bought for the ${chip} squad in GW${opt.gw}`]} />
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">• No changes: your planned squad is already the best for this chip</p>
      )}
      {squad.length ? (
        <div className="mt-5">
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Resulting squad</div>
          <SquadPitch gk={byPos("GK")} def={byPos("DEF")} mid={byPos("MID")} fwd={byPos("FWD")} bench={squad.filter((p) => !p.is_start).map(toSP)} opponents={opponents} gw={opt.gw} />
        </div>
      ) : null}
    </Panel>
  );
}

function Panel({ title, bullets, children }: { title: string; bullets: string[]; children?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card px-4 py-4">
      <div className="text-sm font-semibold">{title}</div>
      <ul className="mt-1.5 space-y-0.5 text-sm text-muted-foreground">
        {bullets.map((b, i) => (
          <li key={i}>• {b}</li>
        ))}
      </ul>
      {children ? <div className="mt-4">{children}</div> : null}
    </section>
  );
}

function CardList({
  cards,
  ownership,
  why,
}: {
  cards: ChipCard[];
  ownership: Record<number, number>;
  why: (p: ChipCard) => string[];
}) {
  return (
    <ul className="space-y-1.5">
      {cards.map((p) => {
        const own = ownership[p.fpl_id];
        return (
          <li key={p.fpl_id} className="flex items-center gap-2 rounded-lg border border-border/50 px-3 py-1.5 text-sm">
            <span className="w-8 text-[10px] font-bold text-muted-foreground">{p.position}</span>
            <span className="flex-1 truncate font-medium">
              <PlayerLink id={p.fpl_id} name={p.web_name} /> <span className="text-xs font-normal text-muted-foreground">{p.team_short}</span>
            </span>
            {own != null && own < 10 ? (
              <span className="rounded bg-violet-600 px-1 text-[9px] font-bold text-white" title={`${own.toFixed(1)}% owned`}>
                D
              </span>
            ) : null}
            <span className="tabular-nums text-xs text-muted-foreground">
              {p.now_cost != null ? `£${(p.now_cost / 10).toFixed(1)}` : ""}
            </span>
            <span className="w-10 text-right tabular-nums font-semibold">{p.xp.toFixed(1)}</span>
            <PlayerInfo playerId={p.fpl_id} name={p.web_name} why={why(p)} />
          </li>
        );
      })}
    </ul>
  );
}
