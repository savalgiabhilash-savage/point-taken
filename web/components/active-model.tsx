"use client";

import * as React from "react";
import Link from "next/link";
import { FlaskConical } from "lucide-react";
import { createBrowserSupabase } from "@/lib/supabase/client";

// The model the signed-in user plans with (their active Model Lab model, else Point Taken's), shown on every
// screen: sidebar on desktop, top bar on phones. Lab pages fire MODEL_EVENT after "Plan with this", so it updates
// without a reload.
export const MODEL_EVENT = "pt-model-changed";

export function useActiveModel(): { signedIn: boolean; name: string | null } | null {
  const [state, setState] = React.useState<{ signedIn: boolean; name: string | null } | null>(null);
  React.useEffect(() => {
    const sb = createBrowserSupabase();
    let alive = true;
    const load = async () => {
      const { data: auth } = await sb.auth.getUser();
      if (!auth.user) { if (alive) setState({ signedIn: false, name: null }); return; }
      const { data } = await sb.from("user_models").select("name").eq("user_id", auth.user.id).eq("active", true).maybeSingle();
      if (alive) setState({ signedIn: true, name: (data?.name as string | undefined) ?? null });
    };
    load();
    const { data: sub } = sb.auth.onAuthStateChange(() => load());
    window.addEventListener(MODEL_EVENT, load);
    return () => { alive = false; sub.subscription.unsubscribe(); window.removeEventListener(MODEL_EVENT, load); };
  }, []);
  return state;
}

/** "Model: X" chip linking to the Lab. compact = phone top bar (icon + short name). */
export function ActiveModelChip({ compact = false }: { compact?: boolean }) {
  const m = useActiveModel();
  if (!m?.signedIn) return null;
  const name = m.name ?? "Point Taken";
  const own = !!m.name;
  const title = own ? `Your plans use your model "${name}". Change it in the Lab.` : "Your plans use Point Taken's model. Build your own in the Lab.";
  if (compact) {
    return (
      <Link href="/lab" title={title} aria-label={`Model: ${name}`}
        className={`flex h-9 min-w-0 max-w-[8rem] items-center gap-1 rounded-full border px-2.5 text-xs ${own ? "border-[#c084fc]/60 bg-[#c084fc]/10" : "border-border text-muted-foreground"}`}>
        <FlaskConical className="size-3.5 shrink-0" style={{ color: "#c084fc" }} aria-hidden />
        <span className="truncate font-semibold">{name}</span>
      </Link>
    );
  }
  return (
    <Link href="/lab" title={title}
      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-colors hover:border-[#c084fc] ${own ? "border-[#c084fc]/50 bg-[#c084fc]/10" : "border-border bg-card/40"}`}>
      <FlaskConical className="size-4 shrink-0" style={{ color: "#c084fc" }} aria-hidden />
      <span className="min-w-0 leading-tight">
        <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Planning with</span>
        <span className="block truncate font-semibold">{name}</span>
      </span>
    </Link>
  );
}

/** Players page stat tile: these projections are Point Taken's; names the Lab model your plans use, if any. */
export function ModelTile() {
  const m = useActiveModel();
  return (
    <Link href="/lab" className="block rounded-2xl border border-border bg-card px-4 py-3 hover:border-[#c084fc]/60">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Projections</div>
      <div className="mt-1 font-display text-2xl leading-tight sm:text-3xl">Point Taken</div>
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        <FlaskConical className="size-3 shrink-0" style={{ color: "#c084fc" }} aria-hidden />
        {m?.name ? <>Your plans use <b className="truncate text-foreground">{m.name}</b></> : m?.signedIn ? "Your plans use them too" : "Make your own in the Lab"}
      </div>
    </Link>
  );
}
