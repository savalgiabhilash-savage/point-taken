"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Bell, Brain, CalendarCheck, Gauge, Layers, ScanLine, Search, Shirt, Sparkles, Target, Users, Wand2, X } from "lucide-react";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { LATEST_RELEASE, RELEASES, SETUP_SEEN, WALKTHROUGH_EVENT, openWalkthrough, type WalkthroughSignal } from "@/lib/walkthrough";

// "What's new" and the way into first-time setup (content in lib/walkthrough.ts). An account that hasn't finished
// setup (components/setup.tsx) is sent there once per visit from My Team, then sees a small "Finish setting up" card.
// Everyone else gets a "What's new" card when a release is newer than the last one they saw; it reopens from the Guide
// and More. Hidden on the public landing, login and setup pages.
const ICONS = { Bell, Brain, CalendarCheck, Gauge, Layers, ScanLine, Search, Shirt, Sparkles, Target, Users, Wand2 } as const;
const HIDDEN = ["/", "/welcome", "/login", "/setup"];

export function Walkthrough() {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = React.useState(false); // the What's new window
  const [setup, setSetup] = React.useState(false); // first-time setup not finished
  const [card, setCard] = React.useState(false); // the small "What's new" prompt
  const [i, setI] = React.useState(0);

  React.useEffect(() => {
    const sb = createBrowserSupabase();
    sb.auth.getUser().then(({ data }) => {
      const u = data.user;
      if (!u) return;
      const meta = (u.user_metadata ?? {}) as { onboarded?: boolean; seen_release?: string };
      if (!meta.onboarded) {
        let seen = false;
        try { seen = !!sessionStorage.getItem(SETUP_SEEN); } catch {}
        setSetup(true);
        if (!seen && window.location.pathname === "/team") router.replace("/setup");
      }
      else if ((meta.seen_release ?? "") < LATEST_RELEASE) setCard(true);
    });
    const on = (e: Event) => {
      const which = (e as CustomEvent<WalkthroughSignal>).detail;
      if (which === "new") { setI(0); setCard(false); setOpen(true); }
      else setSetup(which === "pending");
    };
    window.addEventListener(WALKTHROUGH_EVENT, on);
    return () => window.removeEventListener(WALKTHROUGH_EVENT, on);
  }, [router]);

  const save = React.useCallback(async (patch: Record<string, unknown>) => {
    try { await createBrowserSupabase().auth.updateUser({ data: patch }); } catch {}
  }, []);
  const close = React.useCallback(() => {
    save({ seen_release: LATEST_RELEASE });
    setOpen(false); setCard(false);
  }, [save]);

  React.useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, close]);

  if (HIDDEN.includes(path)) return null;
  const rel = RELEASES[0];

  const corner = "fixed bottom-24 left-4 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-brand/40 bg-card/95 p-4 shadow-2xl backdrop-blur md:bottom-6 md:left-auto md:right-24";
  if (!open && setup) {
    return (
      <div className={corner}>
        <p className="text-sm font-semibold">Finish setting up</p>
        <p className="mt-0.5 text-sm text-muted-foreground">Your team, a few quick questions and a guided tour. Every step can be skipped.</p>
        <div className="mt-3 flex gap-2">
          <Link href="/setup" className="press bg-grad rounded-md px-3 py-1.5 text-sm font-semibold">Continue</Link>
          <button className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground" onClick={() => { setSetup(false); save({ onboarded: true, seen_release: LATEST_RELEASE }); }}>Don&apos;t ask again</button>
        </div>
      </div>
    );
  }
  if (!open) {
    return card ? (
      <div className={corner}>
        <div className="flex items-start gap-3">
          <Sparkles className="mt-0.5 size-5 shrink-0 text-brand" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">What&apos;s new · {rel.date}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{rel.title}</p>
            <div className="mt-3 flex gap-2">
              <button className="press bg-grad rounded-md px-3 py-1.5 text-sm font-semibold" onClick={() => { setI(0); setOpen(true); setCard(false); }}>Show me</button>
              <button className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground" onClick={close}>Later</button>
            </div>
          </div>
          <button aria-label="Dismiss" onClick={close} className="text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
        </div>
      </div>
    ) : null;
  }

  const steps = rel.steps;
  const s = steps[i];
  const Icon = ICONS[s.icon as keyof typeof ICONS] ?? Sparkles;
  const last = i === steps.length - 1;
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-background/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="What's new">
      <div className="lp-border relative w-full max-w-md rounded-2xl bg-card p-6 shadow-2xl">
        <button aria-label="Close" onClick={close} className="absolute right-4 top-4 text-muted-foreground hover:text-foreground"><X className="size-5" /></button>
        <p className="text-xs font-semibold uppercase tracking-widest text-brand">What&apos;s new · {rel.date}</p>
        <div key={i} className="lp-swap">
          <div className="mt-5 grid size-14 place-items-center rounded-xl bg-grad glow"><Icon className="size-7" /></div>
          <h2 className="font-display mt-4 text-3xl">{s.title}</h2>
          <p className="mt-2 text-muted-foreground">{s.body}</p>
          {s.href ? (
            <Link href={s.href} onClick={close} className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">
              {s.cta ?? "Open"} <ArrowRight className="size-3.5" />
            </Link>
          ) : null}
        </div>
        <div className="mt-6 flex items-center gap-3">
          <div className="flex flex-1 gap-1.5">
            {steps.map((_, j) => (
              <button key={j} aria-label={`Step ${j + 1}`} onClick={() => setI(j)} className={`h-1.5 flex-1 rounded-full transition-colors ${j <= i ? "bg-brand" : "bg-muted"}`} />
            ))}
          </div>
          {i > 0 ? (
            <button aria-label="Back" onClick={() => setI(i - 1)} className="press grid size-9 place-items-center rounded-md border border-border"><ArrowLeft className="size-4" /></button>
          ) : null}
          <button onClick={() => (last ? close() : setI(i + 1))} className="press bg-grad rounded-md px-4 py-2 text-sm font-semibold">
            {last ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The tour and What's new (Guide page). */
export function WalkthroughButtons() {
  return (
    <div className="flex flex-wrap gap-2">
      <Link href="/setup?step=tour" className="press bg-grad rounded-md px-4 py-2 text-sm font-semibold">Take the tour</Link>
      <button onClick={() => openWalkthrough("new")} className="press rounded-md border border-border px-4 py-2 text-sm">What&apos;s new</button>
    </div>
  );
}
