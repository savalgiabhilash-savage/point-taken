import Link from "next/link";
import { Lock } from "lucide-react";
import { PRODUCTS, REPLAY } from "@/lib/pricing";

// The Pro paywall (migration 0030): what a free user sees instead of a Pro feature. Server-rendered; the locked
// data itself is never sent (the worker stores only "best for this week" for free users, and Pro pages return
// before loading anything else), so the blurred preview is decoration, not the real plan.
export type Locked = { horizon: number; plan_gain: number; free_gain: number; chips: number };

export function Paywall({ title, lines, locked, preview = true }: { title: string; lines: string[]; locked?: Locked | null; preview?: boolean }) {
  const extra = locked ? Math.max(0, locked.plan_gain - locked.free_gain) : null;
  return (
    <section className="relative mt-5 overflow-hidden rounded-2xl border border-brand/40 bg-card">
      {preview ? (
        <div aria-hidden className="pointer-events-none absolute inset-0 select-none opacity-30 blur-[6px]">
          <div className="grid h-full grid-cols-4 gap-2 p-4">
            {Array.from({ length: 16 }, (_, i) => <div key={i} className="rounded-md bg-muted" />)}
          </div>
        </div>
      ) : null}
      <div className="relative p-5">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-brand"><Lock className="size-3.5" /> Pro</div>
        <h2 className="mt-1 font-display text-xl">{title}</h2>
        {locked && extra != null ? (
          <p className="mt-2 text-sm">
            Your {locked.horizon}-week plan is worth <b className="font-mono">{locked.plan_gain >= 0 ? "+" : ""}{locked.plan_gain.toFixed(1)}</b> projected
            points; this week&apos;s move alone <b className="font-mono">{locked.free_gain >= 0 ? "+" : ""}{locked.free_gain.toFixed(1)}</b>.
            {extra > 0.05 ? <> Pro shows the other <b className="font-mono">+{extra.toFixed(1)}</b>{locked.chips ? <> and when to play your chips</> : null}.</> : null}
          </p>
        ) : null}
        <ul className="mt-2 space-y-0.5 text-sm text-muted-foreground">
          {lines.map((l) => <li key={l}>• {l}</li>)}
          <li>• In our 3-season replay, planning ahead scored ~{REPLAY.pro - REPLAY.free} more points a season than this-week-only picks</li>
        </ul>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link href="/pricing" className="press rounded-md bg-grad glow px-4 py-2 text-xs font-bold uppercase tracking-wide">
            Go Pro · {PRODUCTS.pro.price}/mo
          </Link>
          <Link href="/pricing" className="press rounded-md border border-border px-4 py-2 text-xs font-semibold hover:border-brand/60">
            Season pass {PRODUCTS.pro_season.price}
          </Link>
        </div>
      </div>
    </section>
  );
}
