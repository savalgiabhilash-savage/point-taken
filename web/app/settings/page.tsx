"use client";

import * as React from "react";
import Link from "next/link";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { TeamUpload } from "@/components/team-upload";
import { toast } from "@/components/toast";
import { Loader2, Lock, RefreshCw, Users, CreditCard, SlidersHorizontal, PanelsTopLeft, Bell, Palette, Gift, Cpu, ShieldAlert, ChevronDown, type LucideIcon } from "lucide-react";
import { isOwnerUser } from "@/lib/owner";
import { PageHeader, ThemePicker } from "@/components/shell";
import { AiUsage } from "@/components/ai-usage";
import { Notifications } from "@/components/notifications";
import { PlayStyleSection } from "@/components/play-style";
import { PlanCredits } from "@/components/plan-credits";
import { InviteFriends } from "@/components/invite-friends";
import { DeleteAccount } from "@/components/delete-account";

function Appearance() {
  return (
    <section className="h-full rounded-2xl border border-border bg-card p-5">
      <h2 className="font-display text-lg">Appearance</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">• Saved on this device</p>
      <div className="mt-3"><ThemePicker /></div>
    </section>
  );
}

// Section menu: a sticky list on desktop, a scrolling chip row on phones. ids match App search (lib/command.ts).
type Nav = { id: string; label: string; Icon: LucideIcon };
function SectionMenu({ items }: { items: Nav[] }) {
  return (
    <>
      <nav aria-label="Settings sections" className="sticky top-14 z-20 -mx-4 mb-4 border-b border-border/60 bg-background/90 px-4 py-2 backdrop-blur lg:hidden">
        <div className="fade-right flex gap-2 overflow-x-auto pr-8 [scrollbar-width:none]">
        {items.map((n) => (
          <a key={n.id} href={`#${n.id}`} className="shrink-0 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">{n.label}</a>
        ))}
        </div>
      </nav>
      <nav aria-label="Settings sections" className="sticky top-8 hidden self-start lg:block">
        <ul className="space-y-0.5">
          {items.map(({ id, label, Icon }) => (
            <li key={id}>
              <a href={`#${id}`} className="flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
                <Icon className="size-4" aria-hidden />{label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

export default function SettingsPage() {
  const [ready, setReady] = React.useState(false);
  const [userId, setUserId] = React.useState<string | null>(null);
  const [owner, setOwner] = React.useState(false);
  const [entryId, setEntryId] = React.useState("");
  const [saved, setSaved] = React.useState<number | null>(null);
  const [msg, setMsg] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    const sb = createBrowserSupabase();
    sb.auth.getUser().then(async ({ data }) => {
      const uid = data.user?.id ?? null;
      setUserId(uid);
      setOwner(isOwnerUser(data.user));
      if (uid) {
        const { data: p } = await sb.from("profiles").select("fpl_entry_id").eq("id", uid).maybeSingle();
        if (p?.fpl_entry_id) {
          setEntryId(String(p.fpl_entry_id));
          setSaved(p.fpl_entry_id);
        }
      }
      setReady(true);
    });
  }, []);

  const saveId = async () => {
    const n = parseInt(entryId, 10);
    if (!Number.isInteger(n) || n <= 0) {
      setMsg("Enter a valid FPL entry ID (a number from your team URL).");
      return;
    }
    setBusy(true);
    setMsg(null);
    const sb = createBrowserSupabase();
    const { error } = await sb.from("profiles").upsert({ id: userId, fpl_entry_id: n, updated_at: new Date().toISOString() });
    setBusy(false);
    if (error) setMsg(`Couldn't save: ${error.message}`);
    else {
      setSaved(n);
      setMsg("Saved. Now sync your team below.");
    }
  };

  const sync = async () => {
    setBusy(true);
    setMsg(null);
    try {
      toast("Syncing your team from FPL…", "loading", "sync");
      const res = await fetch("/api/sync", { method: "POST" });
      const data = await res.json();
      setMsg(data.message ?? data.error ?? "Done.");
      toast(data.synced ? "Team synced · re-optimizing your plan" : (data.message ?? data.error ?? "Done."), res.ok && data.synced !== false ? "success" : "error", "sync");
    } catch {
      setMsg("Sync request failed — please retry.");
      toast("Sync failed — please retry", "error", "sync");
    } finally {
      setBusy(false);
    }
  };

  if (!ready) {
    return <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8 text-sm text-muted-foreground">Loading…</main>;
  }

  if (!userId) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <PageHeader title="Settings" />
        <p className="mt-3 text-sm text-muted-foreground">
          <Link href="/login" className="text-brand hover:underline">Log in</Link> to connect your FPL team.
        </p>
        <div className="mt-6 max-w-md"><Appearance /></div>
      </main>
    );
  }

  const items: Nav[] = [
    { id: "team", label: "FPL team", Icon: Users },
    { id: "plan", label: "Plan & credits", Icon: CreditCard },
    { id: "play-style", label: "Play style", Icon: SlidersHorizontal },
    { id: "my-tabs", label: "My tabs", Icon: PanelsTopLeft },
    { id: "notifications", label: "Notifications", Icon: Bell },
    { id: "appearance", label: "Appearance", Icon: Palette },
    { id: "invite", label: "Invite friends", Icon: Gift },
    ...(owner ? [{ id: "ai-usage", label: "AI usage", Icon: Cpu }] : []),
    { id: "delete-account", label: "Account", Icon: ShieldAlert },
  ];
  const card = "rounded-2xl border border-border bg-card p-5";

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Settings">
        <ul>
          <li>• Your FPL team, plan, how the optimizer plans for you, alerts and appearance</li>
        </ul>
      </PageHeader>

      <div className="mt-6 lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8">
        <SectionMenu items={items} />

        {/* Components bring their own top margin; the column's gap spaces them instead. */}
        <div className="space-y-6 [&_section]:mt-0">
          <section id="team" className={`${card} scroll-mt-28`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-lg">Your FPL team</h2>
                <p className="mt-0.5 text-sm text-muted-foreground">• Connect it so every plan, captain and chip call is for your squad</p>
              </div>
              {saved != null ? <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300">Connected · {saved}</span> : null}
            </div>
            <label htmlFor="entry-id" className="mt-4 block text-xs font-medium uppercase tracking-wide text-muted-foreground">FPL entry ID</label>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <input
                id="entry-id"
                inputMode="numeric"
                value={entryId}
                onChange={(e) => setEntryId(e.target.value)}
                placeholder="e.g. 3429940"
                className="h-11 min-w-0 flex-1 basis-40 rounded-xl border border-border bg-background px-4 text-base outline-none sm:text-sm focus:border-brand/60"
              />
              <button onClick={saveId} disabled={busy} className="press h-11 rounded-md bg-grad glow px-4 text-sm font-bold uppercase tracking-wide hover:brightness-110 disabled:opacity-60">
                Save
              </button>
              {saved != null && (
                <button onClick={sync} disabled={busy} className="inline-flex h-11 items-center gap-2 rounded-md border border-border px-4 text-sm font-medium hover:border-brand/60 disabled:opacity-60">
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}Sync now
                </button>
              )}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              From your team&apos;s URL on the FPL site: fantasy.premierleague.com/entry/<b>ID</b>/event/… Your team syncs every 2 hours on its own.
            </p>
            {msg && <p className="mt-3 text-sm text-amber-600 dark:text-amber-500">{msg}</p>}
            <p className="mt-4 flex items-start gap-1.5 text-xs text-muted-foreground">
              <Lock className="mt-0.5 size-3.5 shrink-0 text-brand" />
              <span>
                Your plans and settings are private to your account and encrypted in transit and at rest; other users can&apos;t see
                them and we never sell or share them. <Link href="/privacy" className="text-brand hover:underline">How we protect it</Link>
              </span>
            </p>
            <details className="group mt-4 rounded-xl border border-border/70 bg-background/40">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm">
                <span><b>Or upload a team screenshot</b><span className="block text-xs text-muted-foreground">For unsynced transfers, or preseason when squads are private</span></span>
                <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <div className="border-t border-border/60 px-4 py-3">
                <TeamUpload note="Screenshot your team (from the FPL app or site) and upload it: the app reads the 15 players, captain and bench, and loads them as your team." />
              </div>
            </details>
          </section>

          <div id="plan" className="scroll-mt-28"><PlanCredits /></div>
          <PlayStyleSection userId={userId} />{/* Play style and My tabs, with their own ids */}
          <div className="grid gap-6 md:grid-cols-2">
            <div id="notifications" className="scroll-mt-28 [&>section]:h-full"><Notifications /></div>
            <div id="appearance" className="scroll-mt-28"><Appearance /></div>
          </div>
          <div id="invite" className="scroll-mt-28"><InviteFriends /></div>
          {owner ? <div id="ai-usage" className="scroll-mt-28"><AiUsage userId={userId} /></div> : null}
          <div id="delete-account" className="scroll-mt-28"><DeleteAccount /></div>
        </div>
      </div>
    </main>
  );
}
