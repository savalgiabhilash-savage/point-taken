import Link from "next/link";
import { FlaskConical } from "lucide-react";
import { createServerSupabase } from "@/lib/supabase/server";
import { PageHeader } from "@/components/shell";
import { Paywall } from "@/components/paywall";
import { proAccess } from "@/lib/billing";
import type { SavedModel } from "@/components/model-lab";

// Shared by the four Lab pages (My model, Decisions, Side by side, Replay): sign-in / Pro gate, the header, and
// the step bar that says which model your plans use right now.

export type LabUser = { sb: Awaited<ReturnType<typeof createServerSupabase>>; uid: string; models: SavedModel[]; ready: boolean };

/** null user = not signed in; access false = not Pro. models: [] before migration 0031 (ready false). */
export async function loadLab(): Promise<{ user: LabUser | null; access: boolean }> {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return { user: null, access: false };
  const [{ access }, models] = await Promise.all([
    proAccess(sb),
    sb.from("user_models").select("id, name, dials, decisions, active, updated_at").eq("user_id", auth.user.id).order("updated_at"),
  ]);
  return { user: { sb, uid: auth.user.id, models: (models.data ?? []) as SavedModel[], ready: !models.error }, access };
}

export const STEPS = [
  { n: 1, href: "/lab", label: "Build your model", short: "My model" },
  { n: 2, href: "/lab/decisions", label: "Set how you plan", short: "Decisions" },
  { n: 3, href: "/lab/plans", label: "Compare plans", short: "Side by side" },
  { n: 4, href: "/lab/replay", label: "Test on a past season", short: "Replay" },
];

export function LabHeader({ title, lines, step, models }: { title: string; lines: string[]; step: number; models?: SavedModel[] }) {
  const active = models?.find((m) => m.active);
  return (
    <>
      <PageHeader title={title}>
        <ul>{lines.map((l) => <li key={l}>• {l}</li>)}</ul>
      </PageHeader>
      {models ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#c084fc]/40 bg-[#c084fc]/5 px-3 py-2 text-sm">
          <FlaskConical className="size-4 shrink-0" style={{ color: "#c084fc" }} />
          <span>Your transfers, captain and chips use <b>{active ? active.name : "Point Taken's model"}</b>{active ? "" : " (the default)"}.</span>
          <ol className="ml-auto flex flex-wrap gap-1">
            {STEPS.map((s) => (
              <li key={s.n}>
                <Link href={s.href} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${s.n === step ? "bg-[#c084fc]/25 font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                  <span className="grid size-4 place-items-center rounded-full border border-current text-[10px]">{s.n}</span>{s.short}
                </Link>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </>
  );
}

export function LabGate({ signedIn, title }: { signedIn: boolean; title: string }) {
  if (!signedIn) {
    return <p className="mt-4 text-sm text-muted-foreground"><Link href="/login" className="text-brand hover:underline">Log in</Link> to {title}.</p>;
  }
  return (
    <Paywall
      title="Build your own model"
      preview={false}
      lines={[
        "Your own projections: 29 dials over minutes, attack, defence, fixtures, form, odds, ownership and value, or start from 15 ready-made models",
        "Your own planning: how far ahead, hits, rolls, captain style, bank and when to play each chip",
        "See your plan next to ours, test your decisions on last season, then plan your team with it",
      ]}
    />
  );
}

export function NeedsMigration() {
  return <p className="mt-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">Saving needs the latest database migration. You can still try everything below.</p>;
}
