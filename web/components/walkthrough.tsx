"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowRight, Bell, Brain, CalendarCheck, Gauge, Layers, ScanLine, Search, Shirt, Sparkles, Target, Users, Wand2, X } from "lucide-react";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { LATEST_RELEASE, ONBOARDING, RELEASES, WALKTHROUGH_EVENT, type Step } from "@/lib/walkthrough";

// The onboarding walkthrough and "What's new" (content in lib/walkthrough.ts). New signed-in users see the
// walkthrough once; users who have seen it get a small "What's new" card when a release is newer than the last
// one they saw. Both reopen from the Guide (openWalkthrough). Hidden on the public landing and login pages.
const ICONS = { Bell, Brain, CalendarCheck, Gauge, Layers, ScanLine, Search, Shirt, Sparkles, Target, Users, Wand2 } as const;
const HIDDEN = ["/", "/welcome", "/login"];

export function Walkthrough() {
  const path = usePathname();
  const [mode, setMode] = React.useState<null | "onboarding" | "new">(null);
  const [card, setCard] = React.useState(false); // the small "What's new" prompt
  const [i, setI] = React.useState(0);

  React.useEffect(() => {
    const sb = createBrowserSupabase();
    sb.auth.getUser().then(({ data }) => {
      const u = data.user;
      if (!u) return;
      const meta = (u.user_metadata ?? {}) as { onboarded?: boolean; seen_release?: string };
      if (!meta.onboarded) { setI(0); setMode("onboarding"); }
      else if ((meta.seen_release ?? "") < LATEST_RELEASE) setCard(true);
    });
    const open = (e: Event) => { setI(0); setCard(false); setMode((e as CustomEvent<"onboarding" | "new">).detail); };
    window.addEventListener(WALKTHROUGH_EVENT, open);
    return () => window.removeEventListener(WALKTHROUGH_EVENT, open);
  }, []);

  const save = React.useCallback(async (patch: Record<string, unknown>) => {
    try { await createBrowserSupabase().auth.updateUser({ data: patch }); } catch {}
  }, []);
  const close = React.useCallback(() => {
    // Finishing either walkthrough marks both as seen: a new user doesn't need "What's new" straight after.
    save({ onboarded: true, seen_release: LATEST_RELEASE });
    setMode(null); setCard(false);
  }, [save]);

  React.useEffect(() => {
    if (!mode) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [mode, close]);

  if (HIDDEN.includes(path)) return null;
  const rel = RELEASES[0];

  if (!mode) {
    return card ? (
      <div className="fixed bottom-24 left-4 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-brand/40 bg-card/95 p-4 shadow-2xl backdrop-blur md:bottom-6 md:left-auto md:right-24">
        <div className="flex items-start gap-3">
          <Sparkles className="mt-0.5 size-5 shrink-0 text-brand" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">What&apos;s new · {rel.date}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{rel.title}</p>
            <div className="mt-3 flex gap-2">
              <button className="press bg-grad rounded-md px-3 py-1.5 text-sm font-semibold" onClick={() => { setI(0); setMode("new"); setCard(false); }}>Show me</button>
              <button className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground" onClick={close}>Later</button>
            </div>
          </div>
          <button aria-label="Dismiss" onClick={close} className="text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
        </div>
      </div>
    ) : null;
  }

  const steps: Step[] = mode === "onboarding" ? ONBOARDING : rel.steps;
  const s = steps[i];
  const Icon = ICONS[s.icon as keyof typeof ICONS] ?? Sparkles;
  const last = i === steps.length - 1;
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-background/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={mode === "onboarding" ? "Welcome tour" : "What's new"}>
      <div className="lp-border relative w-full max-w-md rounded-2xl bg-card p-6 shadow-2xl">
        <button aria-label="Close" onClick={close} className="absolute right-4 top-4 text-muted-foreground hover:text-foreground"><X className="size-5" /></button>
        <p className="text-xs font-semibold uppercase tracking-widest text-brand">{mode === "onboarding" ? "Welcome tour" : `What's new · ${rel.date}`}</p>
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
        {!last ? <button onClick={close} className="mt-3 text-xs text-muted-foreground hover:text-foreground">Skip the tour</button> : null}
      </div>
    </div>
  );
}

/** Buttons to reopen either walkthrough (Guide page). */
export function WalkthroughButtons() {
  return (
    <div className="flex flex-wrap gap-2">
      <button onClick={() => window.dispatchEvent(new CustomEvent(WALKTHROUGH_EVENT, { detail: "onboarding" }))} className="press bg-grad rounded-md px-4 py-2 text-sm font-semibold">Replay the welcome tour</button>
      <button onClick={() => window.dispatchEvent(new CustomEvent(WALKTHROUGH_EVENT, { detail: "new" }))} className="press rounded-md border border-border px-4 py-2 text-sm">What&apos;s new</button>
    </div>
  );
}
