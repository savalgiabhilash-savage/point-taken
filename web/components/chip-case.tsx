"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { PlayerLink } from "@/components/player-link";
import { chipVerdict } from "@/lib/chips";
import { costLines, fixtureRows, opponents, partText, reasons, riskLines, score, weekNote, type ChipFixtures } from "@/lib/chip-case";
import type { ChipEntry, ChipOption } from "@/components/chip-strategy";

const sgn = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)}`;
const tone = (v: number) =>
  v > 0.05 ? "text-emerald-700 dark:text-emerald-300" : v < -0.05 ? "text-rose-700 dark:text-rose-300" : "text-muted-foreground";
export type Moves = { gw: number; in: string[]; out: string[]; hits: number }[];

function More({ title, hint, open, children }: { title: string; hint?: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group/more border-t border-border/60">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-sm font-semibold">{title}</span>
          {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open/more:rotate-180" aria-hidden />
      </summary>
      <div className="px-4 pb-4 text-sm">{children}</div>
    </details>
  );
}

/** Five equal bands over every club and week in view (as on Fixtures): green = among the easiest. */
function bands(fx: ChipFixtures, gws: number[], defence: boolean) {
  const all = Object.keys(fx).flatMap((c) => gws.map((g) => score(fx, c, g, defence)));
  return (v: number) => {
    const q = all.filter((x) => x < v).length / Math.max(1, all.length);
    return q >= 0.8 ? "bg-emerald-500 text-emerald-950"
      : q >= 0.6 ? "bg-lime-300 text-lime-950"
      : q >= 0.4 ? "bg-slate-300 text-slate-900 dark:bg-slate-500/70 dark:text-slate-50"
      : q >= 0.2 ? "bg-orange-400 text-orange-950" : "bg-rose-500 text-rose-950";
  };
}

function Fixtures({ opt, fx, gws }: { opt: ChipOption; fx: ChipFixtures; gws: number[] }) {
  const rows = fixtureRows(opt, fx, gws);
  const shown = gws.filter((g) => g >= opt.gw - 2).slice(0, 10); // so the chosen week is on screen on a phone
  const steady = rows.filter((r) => r.swing.startsWith("Little change"));
  const atk = bands(fx, gws, false), def = bands(fx, gws, true);
  return (
    <>
      <div className="-mx-1 overflow-x-auto" tabIndex={0} role="region" aria-label="Fixtures of the clubs it targets">
        <table className="border-separate border-spacing-1 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 bg-card text-left font-medium text-muted-foreground">Club</th>
              {shown.map((g) => <th key={g} className={`px-1 font-medium ${g === opt.gw ? "text-foreground" : "text-muted-foreground"}`}>GW{g}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.club}${r.defence}`}>
                <th scope="row" className="sticky left-0 bg-card pr-2 text-left align-top font-semibold">
                  {r.club} <span className="font-normal text-muted-foreground">{r.defence ? "defence" : "attack"}</span>
                  <span className="block w-24 font-normal text-muted-foreground">{r.names.join(", ")}</span>
                </th>
                {shown.map((g) => {
                  const v = score(fx, r.club, g, r.defence);
                  return (
                    <td key={g} className={`min-w-14 rounded px-1 py-1 text-center ${(r.defence ? def : atk)(v)} ${g === opt.gw ? "outline-2 outline-sky-500" : ""}`}>
                      <span className="block font-semibold">{opponents(fx, r.club, g)}</span>
                      <span className="tabular-nums">{r.defence ? `${Math.round(v * 100)}%` : v.toFixed(1)}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-2 space-y-1 text-xs">
        {rows.filter((r) => !steady.includes(r)).map((r) => <li key={`${r.club}${r.defence}`}>• <b>{r.club}</b> {r.defence ? "defence" : "attack"}: {r.swing}</li>)}
        {steady.length ? <li>• Little change: {steady.map((r) => `${r.club} ${r.defence ? "defence" : "attack"}`).join(", ")}</li> : null}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">
        Attack = the club&apos;s expected goals; defence = its clean-sheet chance. Green is among the easiest of all 20 clubs in these weeks.
        GW{opt.gw} is outlined; @ means away.
      </p>
    </>
  );
}

/** The full case for playing a chip in one gameweek: short reasons first, each part of the working one tap away. */
export function ChipCaseView({ chip, opt, fixtures, gws, without, path, onWeek }: {
  chip: ChipEntry; opt: ChipOption; fixtures: ChipFixtures | null; gws: number[]; without: Moves | null; path: Moves; onWeek: (gw: number) => void;
}) {
  const k = opt.case;
  const [all, setAll] = React.useState(false);
  if (!k) return null;
  // Many weeks (the look ahead to GW38): the five best and the one open, the rest one tap away.
  const best5 = new Set([...chip.options].sort((a, b) => b.gain - a.gain).slice(0, 5).map((o) => o.gw));
  const weeks = all || chip.options.length <= 8 ? chip.options : chip.options.filter((o) => best5.has(o.gw) || o.gw === opt.gw);
  const widest = Math.max(...chip.options.map((o) => Math.abs(o.gain)), 0.1);
  const big = Math.max(...k.parts.map((p) => Math.abs(p.pts)), 0.1);
  const { risks, change } = riskLines(chip, opt);
  const picks = k.alts.filter((a) => a.give > 0.05);
  const diff = (without ?? []).filter((w) => {
    const p = path.find((x) => x.gw === w.gw);
    return !p || p.in.join() !== w.in.join() || p.out.join() !== w.out.join();
  });
  const moves = (w?: Moves[number]) => (w && w.in.length ? `${w.out.join(", ")} → ${w.in.join(", ")}${w.hits ? ` (−${w.hits * 4})` : ""}` : "no transfer");
  const tc = chip.chip === "Triple Captain", wc = chip.chip === "Wildcard";
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div data-tour="chip-why" className="px-4 py-4">
        <h2 className="font-display text-lg">{opt.gw !== (chip.plan_gw ?? chip.gw) ? `If you played it in GW${opt.gw}` : chipVerdict(chip).none ? `The closest week: GW${opt.gw}` : `The case for GW${opt.gw}`}</h2>
        <ul className="mt-1.5 space-y-1 text-sm">{reasons(chip, opt, fixtures, gws).map((r) => <li key={r}>• {r}</li>)}</ul>
        <p className="mt-2 text-sm"><span className="font-semibold text-amber-700 dark:text-amber-300">Main risk:</span> {risks[0]}</p>
      </div>

      <div data-tour="chip-weeks" className="border-t border-border/60 px-4 py-4">
        <h3 className="text-sm font-semibold">{weeks.length < chip.options.length ? `The best of ${chip.options.length} weeks checked` : "Every week checked"}</h3>
        <ul className="mt-2 space-y-1">
          {weeks.map((o) => (
            <li key={o.gw}>
              <button
                type="button"
                onClick={() => onWeek(o.gw)}
                aria-pressed={o.gw === opt.gw}
                className={`grid w-full grid-cols-[3rem_3rem_minmax(0,1fr)] items-center gap-x-2 rounded-lg border px-2.5 py-2 text-left text-xs ${
                  o.gw === opt.gw ? "border-sky-400/60 bg-sky-400/10" : "border-border/50 hover:border-border"
                }`}
              >
                <span className="font-semibold">GW{o.gw}</span>
                <span className={`font-semibold tabular-nums ${o.case?.early ? "text-muted-foreground" : tone(o.gain)}`}>{o.case?.early ? "–" : sgn(o.gain)}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span className={`block h-full rounded-full ${o.gain >= 0 ? "bg-emerald-500" : "bg-rose-500"}`} style={{ width: `${o.case?.early ? 0 : (100 * Math.abs(o.gain)) / widest}%` }} />
                </span>
                <span className="col-span-3 mt-1 text-muted-foreground">{weekNote(chip.chip, o, fixtures)}</span>
              </button>
            </li>
          ))}
        </ul>
        {chip.options.length > 8 ? (
          <button type="button" onClick={() => setAll(!all)} className="mt-1 min-h-11 text-sm font-semibold text-brand hover:underline">
            {all ? "Show only the best weeks" : `Show all ${chip.options.length} weeks`}
          </button>
        ) : null}
        <p className="mt-2 text-xs text-muted-foreground">Extra projected points compared with not playing it. Tap a week to see its case.
          {chip.chip !== "Wildcard" ? "" : opt.weeks ? " Each week counts the 8 gameweeks from it (fewer near GW38)." : " Later weeks count fewer gameweeks, so their numbers aren't fully comparable."}</p>
      </div>

      {fixtures ? (
        <More title="Fixtures it targets" hint="Who they play, and how their fixtures swing"><Fixtures opt={opt} fx={fixtures} gws={gws} /></More>
      ) : null}
      <More
        title={wc ? "Week by week after it" : "Where the gain comes from"}
        hint={`${k.old.toFixed(1)} pts without it, ${k.new.toFixed(1)} with it`}
        open={wc}
      >
        <ul className="space-y-2">
          {k.parts.map((p, i) => {
            const x = partText(p);
            return (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_3.5rem] items-center gap-2 text-xs">
                <span>
                  {x.label}{x.note ? <span className="text-muted-foreground"> · {x.note}</span> : null}
                  <span className="mt-1 block h-1 rounded-full bg-muted" aria-hidden>
                    <span className={`block h-full rounded-full ${p.pts >= 0 ? "bg-emerald-500" : "bg-rose-500"}`} style={{ width: `${(100 * Math.abs(p.pts)) / big}%` }} />
                  </span>
                </span>
                <span className={`text-right font-semibold tabular-nums ${tone(p.pts)}`}>{sgn(p.pts)}</span>
              </li>
            );
          })}
          <li className="grid grid-cols-[minmax(0,1fr)_3.5rem] gap-2 border-t border-border/60 pt-1.5 text-sm font-semibold">
            <span>Total</span><span className={`text-right tabular-nums ${tone(opt.gain)}`}>{sgn(opt.gain)}</span>
          </li>
        </ul>
        {k.parts.length > 1 ? <p className="mt-1.5 text-xs text-muted-foreground">Each line is rounded, so together they can differ from the total by a few tenths.</p> : null}
      </More>
      {picks.length ? (
        <More title={tc ? "Why this captain" : "Why these players"} hint={tc ? "Against the next best in your team" : "Against the best player you could afford instead"}>
          <ul className="space-y-1 text-xs">
            {picks.map((a) => (
              <li key={`${a.id}-${a.alt_id}`}>
                • <PlayerLink id={a.id} name={a.name} /> ({a.club}) {a.xp.toFixed(1)}, over <PlayerLink id={a.alt_id} name={a.alt} /> ({a.alt_club}) {a.alt_xp.toFixed(1)}: <b>{sgn(a.give)}</b>
                {a.give < 0.3 ? <span className="text-muted-foreground"> · near-equal</span> : null}
              </li>
            ))}
          </ul>
          {chip.chip === "Wildcard" && k.weeks?.length ? (
            <p className="mt-1.5 text-xs text-muted-foreground">Points over GW{k.weeks[0]}{k.weeks.length > 1 ? `–${k.weeks[k.weeks.length - 1]}` : ""}.</p>
          ) : null}
        </More>
      ) : null}
      <More title="What it costs you">
        <ul className="space-y-0.5 text-xs">{costLines(chip, opt).map((l) => <li key={l}>• {l}</li>)}</ul>
        {chip.plan_gw === opt.gw && diff.length ? (
          <div className="mt-2 text-xs">
            <p className="font-semibold">How your chips change your transfers</p>
            <ul className="mt-1 space-y-1">
              {diff.map((w) => (
                <li key={w.gw}>• GW{w.gw}: {moves(path.find((x) => x.gw === w.gw))} <span className="text-muted-foreground">(without chips: {moves(w)})</span></li>
              ))}
            </ul>
          </div>
        ) : null}
      </More>
      <More title="Risks, and what would change this">
        <ul className="space-y-0.5 text-xs">{risks.map((l) => <li key={l}>• {l}</li>)}</ul>
        {change.length ? (
          <>
            <p className="mt-2 text-xs font-semibold">What would change it</p>
            <ul className="mt-0.5 space-y-0.5 text-xs">{change.map((l) => <li key={l}>• {l}</li>)}</ul>
          </>
        ) : null}
      </More>
    </section>
  );
}
