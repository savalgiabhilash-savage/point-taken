"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, X } from "lucide-react";
import { SECTIONS, inkMix } from "@/lib/sections";
import { STOPS, TOUR_EVENT, TOUR_KEY, startTour, type Stop } from "@/lib/tour";
import { createBrowserSupabase } from "@/lib/supabase/client";

// The guided tour: one popup per page (lib/tour.ts), on the real page, with the part it describes lit up and the rest
// dimmed. "Look around" shrinks it to a small button so the page can be used, then carries on from the same stop.
// Where you are is kept for the browser session, so a reload doesn't lose it.

type Box = { x: number; y: number; w: number; h: number };
type At = { i: number; paused: boolean };
const GAP = 12;

const visible = (el: Element | null): el is HTMLElement => !!el && el.getBoundingClientRect().height > 0;

/** What the stop lights up: its target, or the first real block under the page's title. */
function findTarget(s: Stop): HTMLElement | null {
  if (s.target) {
    const el = document.querySelector(s.target);
    if (visible(el)) return el;
  }
  const main = document.querySelector("main");
  if (!main) return null;
  const blocks = [...main.children].filter((el) => visible(el) && !["HEADER", "NAV", "SCRIPT"].includes(el.tagName));
  return (blocks.find((el) => el.getBoundingClientRect().height >= 90) ?? main.querySelector("header")) as HTMLElement | null;
}

/** On the stop's page. /preview forwards to /preview/<gameweek>, so pages below it count too. */
const isAt = (path: string, s: Stop) => path === s.href || path.startsWith(s.href + "/");

function boxOf(el: HTMLElement, pad: number): Box {
  const r = el.getBoundingClientRect();
  return { x: r.left - pad, y: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2 };
}

export function Tour() {
  const path = usePathname();
  const router = useRouter();
  const [at, setAt] = React.useState<At | null>(null);
  const [signedIn, setSignedIn] = React.useState(false);
  const [view, setView] = React.useState<{ target: Box | null; tabs: Box[]; vw: number; vh: number; h: number; slide: boolean } | null>(null);
  const root = React.useRef<HTMLDivElement>(null);
  const card = React.useRef<HTMLDivElement>(null);
  const arrived = React.useRef(-1);

  const stops = React.useMemo(() => STOPS.filter((s) => signedIn || !s.signedIn), [signedIn]);
  const i = at ? Math.min(at.i, stops.length - 1) : 0;
  const stop = stops[i];
  const on = !!at && !at.paused;

  const go = (next: At | null) => {
    try {
      if (next) sessionStorage.setItem(TOUR_KEY, JSON.stringify(next));
      else sessionStorage.removeItem(TOUR_KEY);
    } catch {}
    setAt(next);
  };

  // Start (or pick up after a reload)
  React.useEffect(() => {
    const saved = (): At | null => { try { return JSON.parse(sessionStorage.getItem(TOUR_KEY) ?? "null"); } catch { return null; } };
    const read = () => {
      if (!saved()) return;
      // Read again once the account is known: the tour may have moved on, or been closed, in the meantime.
      createBrowserSupabase().auth.getSession().then(({ data }) => {
        const now = saved();
        if (!now) return;
        setSignedIn(!!data.session);
        setAt((cur) => cur ?? now);
      });
    };
    const start = () => { arrived.current = -1; setAt(null); read(); };
    read();
    window.addEventListener(TOUR_EVENT, start);
    return () => window.removeEventListener(TOUR_EVENT, start);
  }, []);

  // Open the stop's page. Leaving it some other way (the browser's Back) pauses the tour instead of fighting it.
  React.useEffect(() => {
    if (!on) return;
    if (isAt(path, stop)) arrived.current = i;
    else if (arrived.current !== i) router.push(stop.href);
    else go({ i, paused: true });
  }, [on, i, path, stop, router]);

  // Find the target (the page may still be loading), bring it into view, then follow it.
  React.useEffect(() => {
    if (!on) return;
    let raf = 0, last = "", scrolled = -1e9, theirs = false;
    const took = () => { theirs = true; };
    const began = performance.now();
    const tick = () => {
      const here = isAt(window.location.pathname, stop);
      // Wait for the named target before settling for the fallback: it can stream in after the rest.
      const named = !stop.target || visible(document.querySelector(stop.target)) || performance.now() - began > 4000;
      const el = here && named ? findTarget(stop) : null;
      // Line it up under the sticky bars, again if the page grows above it, until the reader scrolls for themselves.
      if (el && !stop.fixed && !theirs && performance.now() - scrolled > 700 && performance.now() - began < 15000) {
        const bars = [...document.querySelectorAll<HTMLElement>(".sticky.top-0, .sticky.top-14")].filter((b) => visible(b) && b.offsetWidth > window.innerWidth * 0.9);
        const off = el.getBoundingClientRect().top - bars.reduce((n, b) => n + b.offsetHeight, 0) - 20;
        if (Math.abs(off) > 8) {
          scrolled = performance.now();
          window.scrollTo({ top: window.scrollY + off, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        }
      }
      const tabs = here ? [...document.querySelectorAll<HTMLElement>('nav[aria-label="Main"] [aria-current="page"], nav[aria-label="Section"] [aria-current="page"]')].filter(visible).map((t) => boxOf(t, 2)) : [];
      const next = { target: el ? boxOf(el, 6) : null, tabs, vw: document.documentElement.clientWidth, vh: window.innerHeight, h: card.current?.offsetHeight ?? 0 };
      const key = JSON.stringify(next);
      if (key !== last) { last = key; setView((v) => ({ ...next, slide: !!v?.h })); } // the first placing doesn't slide
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener("wheel", took, { passive: true });
    window.addEventListener("touchmove", took, { passive: true });
    return () => { cancelAnimationFrame(raf); window.removeEventListener("wheel", took); window.removeEventListener("touchmove", took); };
  }, [on, stop]);

  // While a popup is open the page behind it can be seen and scrolled, not tapped or tabbed into.
  React.useEffect(() => {
    if (!on) return;
    const rest = [...document.body.children].filter((el) => el !== root.current && el instanceof HTMLElement && !el.inert) as HTMLElement[];
    rest.forEach((el) => { el.inert = true; });
    return () => rest.forEach((el) => { el.inert = false; });
  }, [on]);
  React.useEffect(() => { if (on) card.current?.focus({ preventScroll: true }); }, [on, i]);

  React.useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") go(null);
      else if (e.key === "ArrowRight" && i < stops.length - 1) go({ i: i + 1, paused: false });
      else if (e.key === "ArrowLeft" && i > 0) go({ i: i - 1, paused: false });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [on, i, stops.length]);

  if (!at) return null;

  if (at.paused) {
    return (
      <div className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] left-4 z-50 flex items-center rounded-full border border-brand/50 bg-card shadow-2xl md:bottom-6 md:left-auto md:right-24">
        <button type="button" onClick={() => { arrived.current = -1; go({ i, paused: false }); }} className="press min-h-11 rounded-full bg-grad px-4 text-sm font-bold">Continue the tour · {i + 1} of {stops.length}</button>
        <button type="button" aria-label="End the tour" onClick={() => go(null)} className="grid size-11 place-items-center text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
      </div>
    );
  }

  const tab = SECTIONS.find((s) => s.key === stop.tab)!;
  const last = i === stops.length - 1;
  const { vw = 0, vh = 0, h = 0, target = null, tabs = [], slide = false } = view ?? {};
  const wide = vw >= 768;
  // Below the lit part if it fits, else above it, else over its lower end (clear of the phone tab bar).
  const floor = vh - (wide ? GAP : 100);
  const w = Math.min(400, vw - GAP * 2);
  let top = Math.max(GAP, floor - h);
  if (target && target.y + target.h + GAP + h <= floor) top = Math.max(GAP, target.y + target.h + GAP);
  else if (target && target.y - GAP - h >= GAP) top = Math.min(floor - h, target.y - GAP - h);
  const left = Math.max(GAP, Math.min(vw - w - GAP, target ? target.x + target.w / 2 - w / 2 : (vw - w) / 2));
  const hole = (b: Box, k: string) => <rect key={k} x={b.x} y={b.y} width={b.w} height={b.h} rx="14" fill="black" />;

  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label={`Tour: ${stop.title}`} className="fixed inset-0 z-[70]">
      <svg aria-hidden className="absolute inset-0 size-full">
        <mask id="tour-mask">
          <rect width="100%" height="100%" fill="white" />
          {target ? hole(target, "t") : null}
          {tabs.map((b, k) => hole(b, `n${k}`))}
        </mask>
        <rect width="100%" height="100%" fill="rgba(3,7,20,.72)" mask="url(#tour-mask)" />
        {target ? <rect x={target.x} y={target.y} width={target.w} height={target.h} rx="14" fill="none" stroke={tab.color} strokeWidth="2.5" /> : null}
      </svg>
      <div
        ref={card}
        tabIndex={-1}
        style={{ top, left, width: w || undefined, borderColor: tab.color, visibility: h ? "visible" : "hidden" }}
        className={`absolute rounded-2xl border-2 bg-card p-4 shadow-2xl outline-none ${slide ? "transition-[top,left] duration-300 motion-reduce:transition-none" : ""}`}
      >
        <div className="flex items-center gap-2">
          <tab.Icon aria-hidden className="size-4 shrink-0" style={{ color: inkMix(tab.color) }} />
          <p className="min-w-0 flex-1 truncate text-xs font-semibold" style={{ color: inkMix(tab.color) }}>{stop.page === "Ask AI" ? "Ask AI" : `${tab.label} › ${stop.page}`}</p>
          <span className="text-xs tabular-nums text-muted-foreground">{i + 1} of {stops.length}</span>
          <button type="button" aria-label="Close the tour" onClick={() => go(null)} className="-mr-2 -mt-2 grid size-11 place-items-center text-muted-foreground hover:text-foreground"><X className="size-5" /></button>
        </div>
        <div aria-live="polite">
          <p className="font-display text-2xl leading-tight">{stop.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{stop.body}</p>
        </div>
        <div className="mt-3 flex gap-1" role="group" aria-label="Jump to a tab">
          {SECTIONS.map((s) => {
            const first = stops.findIndex((x) => x.tab === s.key), all = stops.filter((x) => x.tab === s.key).length;
            const done = Math.max(0, Math.min(all, i - first + 1));
            return (
              <button key={s.key} type="button" onClick={() => go({ i: first, paused: false })} aria-current={s.key === tab.key ? "step" : undefined} className={`min-h-9 min-w-0 flex-1 text-center text-[11px] ${s.key === tab.key ? "font-semibold" : "text-muted-foreground hover:text-foreground"}`}>
                <span className="block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${(done / all) * 100}%`, backgroundColor: s.color }} /></span>
                <span className="mt-1 block truncate">{s.label}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex items-center gap-2">
          {i > 0 ? <button type="button" aria-label="Back" onClick={() => go({ i: i - 1, paused: false })} className="press grid size-11 shrink-0 place-items-center rounded-md border border-border"><ArrowLeft className="size-4" /></button> : null}
          <button type="button" onClick={() => go({ i, paused: true })} className="min-h-11 px-2 text-sm text-muted-foreground hover:text-foreground">Look around</button>
          <button type="button" onClick={() => go(last ? null : { i: i + 1, paused: false })} className="press ml-auto min-h-11 rounded-md bg-grad px-5 text-sm font-bold">{last ? "Finish" : "Next"}</button>
        </div>
      </div>
    </div>
  );
}

/** /setup?step=tour: the address every "Take the tour" link uses. */
export function TourStart() {
  const router = useRouter();
  React.useEffect(() => {
    startTour();
    router.replace("/team");
  }, [router]);
  return null;
}
