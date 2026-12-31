"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import type { Insight } from "@/lib/insight";
import Link from "next/link";
import { CompareLink } from "@/components/compare-link";
import { playerHref } from "@/lib/player-slug";
import { PlayerNews } from "@/components/player-news";

// The "i" on every recommended player. Click opens a panel explaining the pick factor by factor:
// his news this gameweek first, then page-specific reasons ("why"), then the model's own reasoning from /api/insight.
export function PlayerInfo({
  playerId,
  name,
  why,
  className,
}: {
  playerId: number;
  name: string;
  why?: string[];
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={`Why ${name}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className={
          className ??
          "inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full bg-zinc-700 font-sans text-[10px] font-bold italic leading-none text-white hover:bg-emerald-600"
        }
      >
        i
      </button>
      {open ? <InsightDialog playerId={playerId} name={name} why={why} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function InsightDialog({
  playerId,
  name,
  why,
  onClose,
}: {
  playerId: number;
  name: string;
  why?: string[];
  onClose: () => void;
}) {
  const [data, setData] = React.useState<Insight | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    fetch(`/api/insight?id=${playerId}`)
      .then(async (r) => {
        const j = await r.json();
        if (!active) return;
        if (!r.ok) setError(j.error ?? "Couldn't load this player.");
        else setData(j as Insight);
      })
      .catch(() => active && setError("Couldn't load this player."));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      active = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [playerId, onClose]);

  // Rendered on <body>: inside the card it shared the card's stacking layer, so other cards' "i" badges
  // (z-10, later in the page) showed on top of the panel. Also stops the page scrolling underneath.
  React.useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Why ${name}`}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85vh] w-full overflow-y-auto rounded-t-2xl border border-border/60 bg-card p-5 text-left text-foreground shadow-2xl sm:max-w-lg sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-lg font-semibold">{data?.player.name ?? name}</div>
            {data ? (
              <div className="text-xs text-muted-foreground">
                {data.player.position} · {data.player.team} · £{data.player.price.toFixed(1)}m ·{" "}
                {data.player.ownership.toFixed(1)}% owned
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-sm text-muted-foreground hover:text-foreground"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/* 1. The answer: this week's points and how sure we are. 2. Why (at most 3). 3. Key facts (5-8, open). 4. News. 5. The method, folded. */}
        {data?.summary ? <Summary s={data.summary} /> : null}
        {why && why.length > 0 ? <Section title="Why this pick" bullets={why.slice(0, 3)} accent /> : null}
        {data && data.facts.length > 0 ? (
          <div className="mt-4">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Key facts</div>
            <ul className="mt-1.5 space-y-1.5 text-sm">
              {data.facts.map((f) => (
                <li key={f.text} className="flex gap-2">
                  <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${f.tone === "good" ? "bg-emerald-400" : f.tone === "watch" ? "bg-amber-400" : "bg-sky-400"}`} />
                  <span>{f.text}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-[11px] text-muted-foreground">Green helps him, amber is a watch-out, blue is context.</p>
          </div>
        ) : null}
        <PlayerNews playerId={playerId} compact />

        {error ? <p className="mt-4 text-sm text-rose-400">{error}</p> : null}
        {!data && !error ? <p className="mt-4 text-sm text-muted-foreground">Loading…</p> : null}
        {data && data.sections.length > 0 ? (
          <details className="group mt-4 rounded-lg border border-border/60 px-3 py-2">
            <summary className="cursor-pointer list-none text-sm font-medium text-muted-foreground group-open:text-foreground">
              How we got this number <span className="text-xs">(tap to open)</span>
            </summary>
            {data.sections.map((s) => <Section key={s.title} title={s.title} bullets={s.bullets} />)}
          </details>
        ) : null}
        {data ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <CompareLink playerId={playerId} />
            <Link href={playerHref(playerId, data.player.name)} className="press inline-flex h-9 items-center rounded-md border border-border bg-card px-3 font-display text-sm hover:border-brand/60">Full player page</Link>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

/** The pop-up's headline: expected points, start chance, and his three likely outcomes as shares of 100%
 *  (2 or less / 3-9 / 10+), which explains the average better than a wide P10-P90 range ("0-13") ever could. */
function Summary({ s }: { s: NonNullable<Insight["summary"]> }) {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const parts = s.pBlank != null && s.pHaul != null
    ? [
        { label: "2 pts or less", p: s.pBlank, cls: "bg-zinc-500" },
        { label: "3–9 pts", p: Math.max(0, 1 - s.pBlank - s.pHaul), cls: "bg-emerald-600" },
        { label: "10+ pts", p: s.pHaul, cls: "bg-emerald-400" },
      ]
    : null;
  return (
    <div className="mt-4 rounded-xl border border-border/60 bg-muted/30 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-xs text-muted-foreground">GW{s.gw}{s.opp ? ` v ${s.opp}` : ""}</div>
        <div><span className="font-display text-3xl tabular-nums">{s.xp.toFixed(1)}</span> <span className="text-xs text-muted-foreground">pts expected</span></div>
      </div>
      {s.pStart != null ? <div className="mt-1 text-sm">Chance he starts: <b className="tabular-nums">{pct(s.pStart)}</b></div> : null}
      {parts ? (
        <div className="mt-3">
          <div className="text-xs text-muted-foreground">How his week could go</div>
          <div className="mt-1 flex h-2.5 overflow-hidden rounded-full" aria-hidden>
            {parts.map((x) => <div key={x.label} className={x.cls} style={{ width: `${100 * x.p}%` }} />)}
          </div>
          <div className="mt-1.5 grid grid-cols-3 gap-1 text-center">
            {parts.map((x) => (
              <div key={x.label}>
                <div className="font-display text-lg tabular-nums leading-5">{pct(x.p)}</div>
                <div className="text-[11px] leading-4 text-muted-foreground">{x.label}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Section({ title, bullets, accent }: { title: string; bullets: string[]; accent?: boolean }) {
  if (!bullets.length) return null;
  return (
    <div className="mt-4">
      <div className={`text-xs font-medium uppercase tracking-wide ${accent ? "text-emerald-400" : "text-muted-foreground"}`}>
        {title}
      </div>
      <ul className="mt-1.5 space-y-1 text-sm">
        {bullets.map((b, i) => (
          <li key={i} className="flex gap-2">
            <span className="mt-0.5 text-emerald-400">•</span>
            <span>{b}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
