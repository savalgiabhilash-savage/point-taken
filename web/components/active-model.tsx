"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown, FlaskConical } from "lucide-react";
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

/** "Model: X" chip linking to the Lab. compact = phone top bar. */
export function ActiveModelChip({ compact = false }: { compact?: boolean }) {
  const m = useActiveModel();
  if (!m?.signedIn) return null;
  const name = m.name ?? "Point Taken";
  const own = !!m.name;
  const title = own ? `Your plans use your model "${name}". Change it in the Lab.` : "Your plans use Point Taken's model. Build your own in the Lab.";
  if (compact) return <CompactModel name={name} own={own} />;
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

/** Phone top bar, a small line under the wordmark: "Default model" or "My model" (model names run to 40 letters, so the
 *  bar never shows one cut off); a tap opens the full name and the way to change it. It sat as a pill beside the icons
 *  and pushed the account button off a 360px screen (2 Jan). */
function CompactModel({ name, own }: { name: string; own: boolean }) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Model: ${name}`}
        className={`press -my-1 flex items-center gap-1 whitespace-nowrap py-1 text-[11px] font-semibold leading-none ${own ? "text-[#d8b4fe]" : "text-muted-foreground"}`}>
        <FlaskConical className="size-3 shrink-0" style={{ color: "#c084fc" }} aria-hidden />
        {own ? "My model" : "Default model"}
        <ChevronDown className="size-3 shrink-0" aria-hidden />
      </button>
      {open ? (
        <div className="absolute inset-x-3 top-full mt-2 rounded-xl border border-border bg-card p-4 shadow-[0_12px_40px_-12px_rgba(0,0,0,.7)]">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Planning with</p>
          <p className="break-words font-display text-xl">{own ? name : "Point Taken's model"}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {own ? "Your own model from the Lab sets your transfers, captain and chips." : "Our default model sets your transfers, captain and chips."}
          </p>
          <Link href="/lab" onClick={() => setOpen(false)} className="press mt-3 inline-flex h-10 items-center rounded-md bg-grad px-4 text-sm font-semibold">
            {own ? "Change model" : "Build your own"}
          </Link>
        </div>
      ) : null}
    </div>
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
