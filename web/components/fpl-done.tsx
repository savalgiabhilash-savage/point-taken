"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { toast } from "@/components/toast";

// "Have you made these changes in FPL?" at the foot of the This week card. `saved` is the plan the user last
// confirmed; a plan that changed since asks again.
export function FplDone({ gw, sig, saved, onDone }: { gw: number; sig: string; saved: string | null; onDone: (done: boolean) => void }) {
  const [busy, setBusy] = React.useState(false);
  const [cur, setCur] = React.useState(saved);
  const done = cur === sig, changed = !done && !!cur?.startsWith(`${gw}|`);
  const save = async (next: string | null) => {
    setBusy(true);
    const res = await fetch("/api/fpl-done", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sig: next }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return toast("Couldn't save, please retry", "error", "fpl-done");
    setCur(next);
    onDone(next === sig);
  };
  return (
    <div id="fpl-done" className="scroll-mt-32 border-t border-border px-4 py-3">
      {done ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300"><Check className="size-4" aria-hidden /> Done in FPL for GW{gw}</span>
          <button type="button" disabled={busy} onClick={() => save(null)} className="min-h-10 text-muted-foreground underline disabled:opacity-60">Undo</button>
          <span className="w-full text-xs text-muted-foreground">We&apos;ll ask again only if your plan changes.</span>
        </div>
      ) : (
        <>
          <p className="text-sm font-semibold">{changed ? "Your plan changed after you confirmed. Is FPL up to date?" : "Have you made these changes in FPL?"}</p>
          <button type="button" disabled={busy} onClick={() => save(sig)} className="press mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-md border border-brand bg-brand-soft px-4 text-sm font-semibold disabled:opacity-60">
            <Check className="size-4" aria-hidden /> Yes, done in FPL
          </button>
          <p className="mt-1.5 text-xs text-muted-foreground">With deadline reminders on, we&apos;ll ask in the last hour until you confirm.</p>
        </>
      )}
    </div>
  );
}
