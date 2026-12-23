"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, X } from "lucide-react";
import { SECTIONS, inkMix } from "@/lib/sections";
import { PAGE_TOURS, STOPS, TOUR_EVENT, TOUR_KEY, startTour, type Stop } from "@/lib/tour";
import { usePagesOff } from "@/lib/use-pages";
import { createBrowserSupabase } from "@/lib/supabase/client";

// The guided tour: one popup per page (lib/tour.ts), on the real page, with the part it describes in a dotted box and the
// rest dimmed. The popup always sits right under or over that box, its arrow on it, and the two move together. The page
// is scrolled for the reader, not by them: "Look around" is for that. "Look around" shrinks it to a small button so the page can be used, then carries on from the same stop.
// Where you are is kept for the browser session, so a reload doesn't lose it.
// "Show me this page" (the i in a page's header) runs the same thing over the parts of one page, and ends on leaving it.

type Box = { x: number; y: number; w: number; h: number };
type At = { i: number; paused: boolean; page?: string; only?: number[] }; // page, only: one page's own tour, and which of its stops are there
type Spot = { target: Box | null; tabs: Box[]; left: number; top: number; w: number; maxH: number; arrow: number; below: boolean; h: number };
const GAP = 12;   // from the screen's edges
const NEAR = 14;  // box to popup, room for the arrow
const GLIDE = 350; // ms from one stop's place to the next

const visible = (el: Element | null): el is HTMLElement => !!el && el.getBoundingClientRect().height > 0;

/** What the stop lights up: the first of its targets that is there, or the first real block under the page's title. */
function findTarget(s: Stop): HTMLElement | null {
  for (const t of s.targets) {
    const el = [...document.querySelectorAll(t)].find(visible);
    if (el) return el as HTMLElement;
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
  const [view, setView] = React.useState<Spot | null>(null);
  const root = React.useRef<HTMLDivElement>(null);
  const card = React.useRef<HTMLDivElement>(null);
  const arrived = React.useRef(-1);
  const shownRef = React.useRef<Spot | null>(null); // where the last stop's box and popup were

  const off = usePagesOff(); // pages they turned off aren't toured
  const page = at?.page, only = at?.only;
  const stops = React.useMemo(() => {
    if (page && PAGE_TOURS[page]) return PAGE_TOURS[page].filter((_, n) => only?.includes(n));
    return STOPS.filter((s) => (signedIn || !s.signedIn) && !off.includes(s.href));
  }, [signedIn, off, page, only]);
  const i = at ? Math.min(at.i, stops.length - 1) : 0;
  const stop = stops[i];
  const on = !!at && !at.paused;

  const go = (to: At | null) => {
    const next = to && { ...at, ...to };
    try {
      if (next) sessionStorage.setItem(TOUR_KEY, JSON.stringify(next));
      else sessionStorage.removeItem(TOUR_KEY);
    } catch {}
    setAt(next);
  };
  // For the effects below: always the latest go, without re-running them on every render.
  const goNow = React.useEffectEvent(go);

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
    const start = () => { arrived.current = -1; shownRef.current = null; setAt(null); read(); };
    read();
    window.addEventListener(TOUR_EVENT, start);
    return () => window.removeEventListener(TOUR_EVENT, start);
  }, []);

  // Open the stop's page. Leaving it some other way (the browser's Back) pauses the tour instead of fighting it.
  React.useEffect(() => {
    if (page && path !== page) {
      const t = setTimeout(() => goNow(null), 0);
      return () => clearTimeout(t);
    }
    if (!on) return;
    if (isAt(path, stop)) arrived.current = i;
    else if (arrived.current !== i) router.push(stop.href);
    else goNow({ i, paused: true });
  }, [on, i, path, stop, router, page]);

  // Find the target (the page may still be loading), scroll it to where the popup fits beside it, then keep both together.
  React.useEffect(() => {
    if (!on) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let began = performance.now();
    let raf = 0, last = "", found = 0;
    let side: "below" | "above" | null = null, from: Spot | null = null, shown: Spot | null = null;
    const tick = () => {
      const now = performance.now(), vw = document.documentElement.clientWidth, vh = window.innerHeight;
      const loading = [...document.querySelectorAll('main[aria-busy="true"]')].some(visible); // app/loading.tsx
      const here = isAt(window.location.pathname, stop) && !loading;
      if (loading) began = now;
      // Wait for a named target before settling for the fallback: it can stream in after the rest.
      const named = stop.targets.some((t) => [...document.querySelectorAll(t)].some(visible)) || now - began > 1500;
      const el = here && named ? findTarget(stop) : null;
      const tabs = here ? [...document.querySelectorAll<HTMLElement>('nav[aria-label="Main"] [aria-current="page"], nav[aria-label="Section"] [aria-current="page"]')].filter(visible).map((t) => boxOf(t, 2)) : [];

      // The free part of the screen: under the sticky bars, over the phone tab bar.
      const bars = [...document.querySelectorAll<HTMLElement>(".sticky.top-0:not(thead), .sticky.top-14")].filter((b) => visible(b) && b.offsetWidth > vw * 0.9);
      const ceil = bars.reduce((n, b) => n + b.offsetHeight, 0) + GAP;
      const nav = [...document.querySelectorAll('nav[aria-label="Main"]')].map((n) => n.getBoundingClientRect()).find((r) => r.height > 0 && r.width > vw * 0.8 && r.top > vh / 2);
      const floor = (nav ? nav.top : vh) - GAP;
      const h = card.current?.offsetHeight ?? 0, w = Math.min(400, vw - GAP * 2);
      const maxH = Math.max(180, floor - ceil - NEAR - 64);

      setView((prev) => {
        if (!el || !h) return { target: null, tabs, w, maxH, h, below: true, arrow: -1, left: prev?.left ?? (vw - w) / 2, top: prev?.h ? Math.min(prev.top, Math.max(GAP, floor - h)) : Math.max(GAP, (vh - h) / 2) };
        return prev;
      });
      if (el && h) {
        if (!found) { found = now; from = shownRef.current; }
        let raw = boxOf(el, 6);
        const x = Math.max(4, raw.x), bw = Math.min(vw - 4, raw.x + raw.w) - x;
        // A part too tall to sit beside the popup is boxed from its top down, as far as it fits.
        const bh = Math.min(raw.h, Math.max(60, floor - ceil - NEAR - h));
        const under = () => raw.y >= ceil - 1 && raw.y + bh + NEAR + h <= floor + 1;
        const over = () => raw.y - NEAR - h >= ceil - 1 && raw.y + Math.min(raw.h, 60) <= floor + 1;
        if (side === "above" && !over()) side = null;
        side ??= under() ? "below" : over() && raw.y + raw.h <= floor + 1 ? "above" : "below";
        if (side === "below" && !under() && !stop.fixed) {
          window.scrollBy({ top: raw.y - ceil, behavior: "instant" }); // at once, so the popup never trails its box
          raw = boxOf(el, 6);
          if (!under() && over()) side = "above"; // the end of the page: no more to scroll
        }
        const below = side === "below";
        const target = { x, y: raw.y, w: bw, h: below ? bh : Math.min(raw.h, Math.max(60, floor - raw.y)) };
        const top = below ? Math.max(GAP, Math.min(floor - h, raw.y + bh + NEAR)) : raw.y - NEAR - h;
        const left = Math.max(GAP, Math.min(vw - w - GAP, x + bw / 2 - w / 2));
        let next: Spot = { target, tabs, w, maxH, h, below, left, top, arrow: Math.max(22, Math.min(w - 22, x + bw / 2 - left)) };
        // Glide from the last stop's place, then follow exactly. Changing sides it jumps: gliding would cross the box.
        const t = calm || !from || from.below !== below ? 1 : Math.min(1, (now - found) / GLIDE), k = 1 - (1 - t) ** 3;
        if (from && k < 1) {
          const mix = (a: number, b: number) => a + (b - a) * k, a = from.target;
          next = { ...next, left: mix(from.left, left), top: mix(from.top, top), target: a ? { x: mix(a.x, target.x), y: mix(a.y, target.y), w: mix(a.w, target.w), h: mix(a.h, target.h) } : target };
        }
        const key = JSON.stringify(next);
        if (key !== last) { last = key; shown = next; setView(next); }
      } else last = "";
      if (shown) shownRef.current = shown;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [on, stop]);

  // The page doesn't scroll under an open popup, so the box and its text can't drift apart.
  React.useEffect(() => {
    const el = root.current;
    if (!on || !el) return;
    const hold = (e: Event) => { if (!card.current?.contains(e.target as Node) || card.current.scrollHeight <= card.current.clientHeight) e.preventDefault(); };
    el.addEventListener("wheel", hold, { passive: false });
    el.addEventListener("touchmove", hold, { passive: false });
    return () => { el.removeEventListener("wheel", hold); el.removeEventListener("touchmove", hold); };
  }, [on]);

  // While a popup is open the page behind it can be seen, not tapped or tabbed into.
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
      if (e.key === "Escape") goNow(null);
      else if (e.key === "ArrowRight" && i < stops.length - 1) goNow({ i: i + 1, paused: false });
      else if (e.key === "ArrowLeft" && i > 0) goNow({ i: i - 1, paused: false });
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
  const { target = null, tabs = [], left = 0, top = 0, w, maxH, h = 0, arrow = -1, below = true } = view ?? {};
  const hole = (b: Box, k: string) => <rect key={k} x={b.x} y={b.y} width={Math.max(0, b.w)} height={Math.max(0, b.h)} rx="12" fill="black" />;

  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label={`Tour: ${stop.title}`} className="fixed inset-0 z-[70]">
      <svg aria-hidden className="absolute inset-0 size-full">
        <mask id="tour-mask">
          <rect width="100%" height="100%" fill="white" />
          {target ? hole(target, "t") : null}
          {tabs.map((b, k) => hole(b, `n${k}`))}
        </mask>
        <rect width="100%" height="100%" fill="rgba(3,7,20,.72)" mask="url(#tour-mask)" />
        {target ? <rect data-tour-box x={target.x} y={target.y} width={Math.max(0, target.w)} height={Math.max(0, target.h)} rx="12" fill="none" stroke={tab.color} strokeWidth="4" strokeLinecap="round" strokeDasharray="0.1 8" /> : null}
      </svg>
      <div className="absolute" style={{ top, left, width: w, visibility: h ? "visible" : "hidden" }}>
      <div
        ref={card}
        tabIndex={-1}
        style={{ borderColor: tab.color, maxHeight: maxH }}
        className="overflow-y-auto overscroll-contain rounded-2xl border-2 bg-card p-4 shadow-2xl outline-none"
      >
        <div className="flex items-center gap-2">
          <tab.Icon aria-hidden className="size-4 shrink-0" style={{ color: inkMix(tab.color) }} />
          <p className="min-w-0 flex-1 truncate text-xs font-semibold" style={{ color: inkMix(tab.color) }}>{page || stop.page === "Ask AI" ? stop.page : `${tab.label} › ${stop.page}`}</p>
          <span className="text-xs tabular-nums text-muted-foreground">{i + 1} of {stops.length}</span>
          <button type="button" aria-label="Close the tour" onClick={() => go(null)} className="-mr-2 -mt-2 grid size-11 place-items-center text-muted-foreground hover:text-foreground"><X className="size-5" /></button>
        </div>
        <div aria-live="polite">
          <p className="font-display text-xl leading-tight sm:text-2xl">{stop.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{stop.body}</p>
        </div>
        {page ? (
          <div aria-hidden className="mt-3 flex gap-1">
            {stops.map((s, n) => <span key={s.title} className={`h-1.5 flex-1 rounded-full ${n > i ? "bg-muted" : ""}`} style={n > i ? undefined : { backgroundColor: tab.color }} />)}
          </div>
        ) : (
        <div className="mt-3 flex gap-1" role="group" aria-label="Jump to a tab">
          {SECTIONS.map((s) => {
            const first = stops.findIndex((x) => x.tab === s.key), all = stops.filter((x) => x.tab === s.key).length;
            const done = Math.max(0, Math.min(all, i - first + 1));
            return (
              <button key={s.key} type="button" onClick={() => go({ i: first, paused: false })} aria-current={s.key === tab.key ? "step" : undefined} className={`min-h-6 min-w-0 flex-1 text-center sm:min-h-9 text-[11px] ${s.key === tab.key ? "font-semibold" : "text-muted-foreground hover:text-foreground"}`}>
                <span className="block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${(done / all) * 100}%`, backgroundColor: s.color }} /></span>
                <span className="mt-1 block truncate max-sm:sr-only">{s.label}</span>
              </button>
            );
          })}
        </div>
        )}
        <div className="mt-2 flex items-center gap-2">
          {i > 0 ? <button type="button" aria-label="Back" onClick={() => go({ i: i - 1, paused: false })} className="press grid size-11 shrink-0 place-items-center rounded-md border border-border"><ArrowLeft className="size-4" /></button> : null}
          <button type="button" onClick={() => go({ i, paused: true })} className="min-h-11 px-2 text-sm text-muted-foreground hover:text-foreground">Look around</button>
          <button type="button" onClick={() => go(last ? null : { i: i + 1, paused: false })} className="press ml-auto min-h-11 rounded-md bg-grad px-5 text-sm font-bold">{last ? "Finish" : "Next"}</button>
        </div>
      </div>
      {target && arrow >= 0 ? <span aria-hidden className={`absolute size-3.5 rotate-45 bg-card ${below ? "-top-[7px] border-l-2 border-t-2" : "-bottom-[7px] border-b-2 border-r-2"}`} style={{ left: arrow - 7, borderColor: tab.color }} /> : null}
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
