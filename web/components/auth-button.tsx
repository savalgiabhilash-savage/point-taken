"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Settings, FileText, LogOut, LogIn, CreditCard, ChevronUp } from "lucide-react";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { isOwnerUser } from "@/lib/owner";
import { useBilling } from "@/components/plan-credits";

// Account menu: avatar button that opens Settings, Plan, Docs (owner only; /docs is gated server-side) and Sign out.
// Signed out, it is a Log in button. placement: "top" = phone header (menu drops down), "side" = sidebar foot, where
// it is one account card: avatar, name, plan, and a Settings gear.
export function AccountMenu({ placement }: { placement: "top" | "side" }) {
  const router = useRouter();
  const path = usePathname();
  const [email, setEmail] = React.useState<string | null>(null);
  const [uid, setUid] = React.useState<string | null>(null);
  const [fullName, setFullName] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState(false);
  const [prev, setPrev] = React.useState(path);
  if (prev !== path) { setPrev(path); setOpen(false); } // close after navigating

  React.useEffect(() => {
    const sb = createBrowserSupabase();
    const meta = (u: { user_metadata?: Record<string, unknown> } | null | undefined) => (u?.user_metadata?.full_name as string | undefined) ?? (u?.user_metadata?.name as string | undefined) ?? null;
    sb.auth.getUser().then(({ data }) => { setEmail(data.user?.email ?? null); setUid(data.user?.id ?? null); setFullName(meta(data.user)); });
    const { data: sub } = sb.auth.onAuthStateChange((_e, session) => { setEmail(session?.user?.email ?? null); setUid(session?.user?.id ?? null); setFullName(meta(session?.user)); });
    return () => sub.subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    await createBrowserSupabase().auth.signOut();
    setEmail(null);
    router.push("/players");
    router.refresh();
  };

  const row = "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm hover:bg-accent";

  if (!email) {
    return (
      <div className={placement === "side" ? "space-y-1" : "flex items-center gap-1"}>
        <Link href="/login" className={`press inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md bg-grad text-sm font-bold uppercase tracking-wide glow ${placement === "side" ? "w-full justify-center px-4" : "px-3 sm:px-4"}`}>
          <LogIn className={`size-4 ${placement === "top" ? "hidden sm:block" : ""}`} aria-hidden /> Log in
        </Link>
        {placement === "side" && (
          <Link href="/settings" className={`${row} text-muted-foreground`}><Settings className="size-4" aria-hidden />Settings</Link>
        )}
        {placement === "top" && (
          <Link href="/settings" aria-label="Settings" className="hidden size-10 sm:flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground">
            <Settings className="size-4" aria-hidden />
          </Link>
        )}
      </div>
    );
  }

  const name = fullName || email.split("@")[0];
  const initial = name[0]?.toUpperCase() ?? "?";
  const menu = open && (
    <>
      <button type="button" aria-label="Close menu" className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
      <div className={`rise absolute z-50 w-60 rounded-2xl border border-border bg-popover p-1.5 shadow-xl ${placement === "side" ? "bottom-full left-0 mb-2" : "right-0 top-full mt-2"}`}>
        <p className="truncate px-3 py-2 text-xs text-muted-foreground">{email}</p>
        <Link href="/settings" className={row}><Settings className="size-4" aria-hidden />Settings</Link>
        <Link href="/settings#plan" className={row}><CreditCard className="size-4" aria-hidden />Plan &amp; credits</Link>
        {isOwnerUser({ id: uid }) && <Link href="/docs" className={row}><FileText className="size-4" aria-hidden />Docs</Link>}
        <button type="button" onClick={signOut} className={row}><LogOut className="size-4" aria-hidden />Sign out</button>
      </div>
    </>
  );
  if (placement === "side") {
    return (
      <div className="relative flex items-center gap-1 rounded-2xl border border-border bg-card/60 p-1.5">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Account menu"
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl p-1 text-left hover:bg-accent">
          <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-grad text-sm font-bold">{initial}</span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-semibold">{name}</span>
            <PlanLabel />
          </span>
          <ChevronUp className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
        <Link href="/settings" aria-label="Settings" title="Settings" aria-current={path === "/settings" ? "page" : undefined}
          className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${path === "/settings" ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
          <Settings className="size-[18px]" aria-hidden />
        </Link>
        {menu}
      </div>
    );
  }
  return (
    <div className="relative flex items-center gap-1">
      {/* Phones: Settings is the first item in this menu (the top bar's space goes to the "Planning with" model chip). */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Account menu"
        className="flex size-10 items-center justify-center"
      >
        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-grad text-sm font-bold">{initial}</span>
      </button>
      {menu}
    </div>
  );
}

/** "Pro", "Pro trial", "Free" or "Owner" under the name in the sidebar account card. */
function PlanLabel() {
  const st = useBilling().info?.state;
  if (!st) return <span className="block h-3.5" />;
  const label = st.owner ? (st.view_as === "free" ? "Owner · viewing Free" : "Owner") : st.pro ? (st.pro_status === "season" ? "Pro season pass" : st.pro_status === "code" ? "Pro (access code)" : "Pro") : st.trial ? "Pro trial" : "Free plan";
  const pro = st.owner || st.pro || st.trial;
  return <span className={`block truncate text-[11px] font-medium ${pro ? "text-brand" : "text-muted-foreground"}`}>{label}</span>;
}
