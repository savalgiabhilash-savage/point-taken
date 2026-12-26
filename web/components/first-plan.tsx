"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { createBrowserSupabase } from "@/lib/supabase/client";

// A new user's first plan: it starts in the cloud when they connect their team (api/sync) and takes a few minutes.
// Polls their latest optimizer_runs row and says what it found, so nobody stares at an empty screen wondering.

type Step = { gw: number; num: number; chip?: string | null };
type Run = { gw: number; transfers: { path?: Step[] } | null; suggested_squad: { web_name: string; is_captain?: boolean }[] | null };

export function FirstPlan({ userId, refreshOnReady = false }: { userId: string; refreshOnReady?: boolean }) {
  const router = useRouter();
  const [run, setRun] = React.useState<Run | null>(null);
  const [slow, setSlow] = React.useState(false);

  React.useEffect(() => {
    const sb = createBrowserSupabase();
    const started = Date.now();
    let stop = false;
    const look = async () => {
      const { data } = await sb.from("optimizer_runs").select("gw, transfers, suggested_squad")
        .eq("user_id", userId).order("created_at", { ascending: false }).limit(1);
      if (stop) return;
      if (data?.[0]) {
        setRun(data[0] as Run);
        stop = true;
        if (refreshOnReady) router.refresh();
      } else if (Date.now() - started > 360_000) setSlow(true);
    };
    look();
    const t = setInterval(() => { if (stop) clearInterval(t); else look(); }, 8_000);
    return () => { stop = true; clearInterval(t); };
  }, [userId, refreshOnReady, router]);

  if (!run) {
    return (
      <div role="status" className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
        <div className="flex items-center gap-2 font-semibold"><Loader2 className="size-4 animate-spin text-brand" aria-hidden />Building your first plan…</div>
        <p className="mt-1 text-muted-foreground">
          {slow
            ? "Taking longer than usual. It keeps going in the background; reload in a minute or two."
            : "It started when you connected your team and usually takes 2 to 4 minutes. You can carry on meanwhile."}
        </p>
      </div>
    );
  }
  const step = run.transfers?.path?.[0];
  const cap = run.suggested_squad?.find((p) => p.is_captain)?.web_name;
  const bits = [
    step?.chip ? `play ${step.chip}` : null,
    step ? (step.num ? `${step.num} transfer${step.num === 1 ? "" : "s"}` : "no transfer (save it)") : null,
    cap ? `captain ${cap}` : null,
  ].filter(Boolean);
  return (
    <div role="status" className="rounded-xl border border-brand/50 bg-brand-soft px-4 py-3 text-sm">
      <div className="flex items-center gap-2 font-semibold"><Check className="size-4 text-brand" aria-hidden />Your GW{step?.gw ?? run.gw} plan is ready</div>
      {bits.length ? <p className="mt-1">{bits.join(" · ").replace(/^./, (c) => c.toUpperCase())}</p> : null}
    </div>
  );
}
