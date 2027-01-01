import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { PageHeader } from "@/components/shell";
import { LocalTime } from "@/components/local-time";
import { MarkRead } from "@/components/notification-bell";
import { KIND_LABEL, NOTIFICATION_COLS, actionFor, type NotificationRow } from "@/lib/notifications";

export const metadata = { title: "Notification · Point Taken" };
export const dynamic = "force-dynamic";

type P = { name: string; xpn: number; xph: number; status?: string; chance?: number | null; news?: string };
type State = { in: number[]; out: number[]; cap: number | null; chip: string | null; hits: number };
const STATUS: Record<string, string> = { d: "doubtful", i: "injured", s: "suspended", u: "unavailable", n: "not in the squad" };
const flag = (p?: { status?: string; chance?: number | null; news?: string }) =>
  !p || !p.status || p.status === "a" ? "" : `${p.chance != null ? `${p.chance}% chance` : STATUS[p.status] ?? "flagged"}${p.news ? `: ${p.news}` : ""}`;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 rounded-lg border border-border bg-card p-4">
      <h2 className="font-display text-lg">{title}</h2>
      <div className="mt-2 text-sm">{children}</div>
    </section>
  );
}

const List = ({ items }: { items: string[] }) => (
  <ul className="space-y-1.5">{items.map((t, i) => <li key={i}>• {t}</li>)}</ul>
);

/** A plan change: what changed, why, the old and new moves, and every involved player's numbers now vs before. */
function PlanChange({ d }: { d: Record<string, unknown> }) {
  const players = (d.players ?? {}) as Record<string, P>;
  const before = (d.before ?? {}) as Record<string, { xph: number; xpn: number }>;
  const h = (d.horizon as number) ?? 5;
  const old = d.old as State | undefined;
  const now = d.state as State | undefined;
  const nm = (i: number | null) => (i == null ? "none" : players[String(i)]?.name ?? `#${i}`);
  const moves = (s?: State) => (s && s.in.length ? s.out.map((o, k) => `${nm(o)} → ${nm(s.in[k])}`).join(", ") : "no transfer");
  const ids = old && now ? [...new Set([...now.in, ...now.out, ...old.in, ...old.out, now.cap, old.cap].filter((i): i is number => i != null))] : [];
  return (
    <>
      {Array.isArray(d.changes) && <Section title="What changed"><List items={d.changes as string[]} /></Section>}
      {Array.isArray(d.why) && <Section title="Why"><List items={d.why as string[]} /></Section>}
      {old && now && (
        <Section title="Old plan vs new plan (this GW)">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">Before</dt><dd>{moves(old)} · captain {nm(old.cap)}{old.chip ? ` · ${old.chip}` : ""}</dd>
            <dt className="text-muted-foreground">Now</dt><dd>{moves(now)} · captain {nm(now.cap)}{now.chip ? ` · ${now.chip}` : ""}</dd>
          </dl>
          {d.confirmed ? <p className="mt-2 text-xs text-muted-foreground">Both include the moves you marked as done in FPL.</p> : null}
        </Section>
      )}
      {ids.length > 0 && (
        <Section title="The players involved">
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="text-xs text-muted-foreground">
                <tr><th className="py-1 text-left font-normal">Player</th><th className="text-right font-normal">Next GW</th>
                  <th className="text-right font-normal">{h} GWs now</th><th className="text-right font-normal">{h} GWs before</th></tr>
              </thead>
              <tbody>
                {ids.map((i) => {
                  const p = players[String(i)], b = before[String(i)];
                  return (
                    <tr key={i} className="border-t border-border align-top">
                      <td className="py-1.5">{p?.name ?? `#${i}`}{flag(p) && <span className="block text-xs text-amber-600 dark:text-amber-300">{flag(p)}</span>}</td>
                      <td className="text-right">{p ? p.xpn.toFixed(1) : "–"}</td>
                      <td className="text-right font-semibold">{p ? p.xph.toFixed(1) : "–"}</td>
                      <td className="text-right text-muted-foreground">{b ? b.xph.toFixed(1) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Projected points. &quot;Before&quot; is what they were at the last plan you heard about for this GW.</p>
        </Section>
      )}
    </>
  );
}

export default async function NotificationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) redirect("/login");
  const nid = Number(id);
  if (!Number.isInteger(nid)) notFound();
  const { data } = await sb.from("notifications").select(NOTIFICATION_COLS).eq("id", nid).maybeSingle();
  if (!data) notFound();
  const n = data as NotificationRow;
  const d = n.detail ?? {};
  const act = actionFor(n);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title={n.title} />
      <p className="mt-3 text-sm text-muted-foreground">
        {KIND_LABEL[n.kind] ?? n.kind}{n.gw ? ` · GW${n.gw}` : ""} · <LocalTime at={n.created_at} weekday />
        {" · "}{n.devices ? `sent to ${n.devices} device${n.devices > 1 ? "s" : ""}` : "not delivered to a device"}
      </p>

      <Section title="The notification">
        <p className="whitespace-pre-line">{n.body}</p>
      </Section>

      {(n.kind === "plan" || (n.kind === "deadline" && Array.isArray(d.changes))) && <PlanChange d={d} />}

      {n.kind === "final" && Array.isArray(d.items) && (
        <>
          <p className="mt-4 text-sm text-muted-foreground">
            A final-hour check {typeof d.stage === "number" ? `${d.stage} min` : ""} before the deadline found these changes for your squad. Official team sheets come
            after the deadline, so these come from FPL&apos;s flags and predicted line-ups.
          </p>
          {(d.items as { kind: string; title: string; body: string; detail: Record<string, unknown> }[]).map((it, i) =>
            it.kind === "plan" ? (
              <div key={i}><PlanChange d={it.detail} /></div>
            ) : (
              <Section key={i} title={it.title}><p className="whitespace-pre-line">{it.body}</p></Section>
            ),
          )}
          {typeof d.plan === "string" && <Section title="Your plan now"><p>{d.plan}</p></Section>}
        </>
      )}

      {(n.kind === "deadline" || n.kind === "confirm") && (
        <Section title="Your plan for this GW">
          {typeof d.about === "string" && <p className="mb-1">{d.about}.</p>}
          <p>{(d.plan as string) ?? "No plan"}</p>
          {typeof d.deadline === "string" && <p className="mt-1 text-muted-foreground">Deadline <LocalTime at={d.deadline} weekday /></p>}
        </Section>
      )}

      {(n.kind === "flag" || n.kind === "lineup") && Array.isArray(d.players) && (
        <Section title="What changed">
          <ul className="space-y-2">
            {(d.players as { id: number; name: string; team: string; why_watched: string; status: string; chance: number | null; news: string }[]).map((p) => (
              <li key={p.id}>
                <b>{p.name}</b> <span className="text-muted-foreground">({p.team}, {p.why_watched})</span>:{" "}
                {n.kind === "lineup" ? p.news : p.status === "a" ? "available again" : flag(p)}
                <Link href={`/news?player=${p.id}`} className="ml-2 text-brand underline">news</Link>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">
            {n.kind === "lineup"
              ? "Predicted line-ups are journalists' guesses from team news, read about a day before the deadline and again ~100 min before it."
              : "You get these for your squad, your Free Hit team and players your plan buys."}
          </p>
        </Section>
      )}

      {n.kind === "news" && Array.isArray(d.articles) && (
        <Section title="The articles">
          <ul className="space-y-2">
            {(d.articles as { id: number; name: string; why_watched: string; title: string; url: string; xp_before: number | null; xp_after: number | null }[]).map((a) => (
              <li key={a.url}>
                <b>{a.name}</b> <span className="text-muted-foreground">({a.why_watched})</span>:{" "}
                <a href={a.url} target="_blank" rel="noreferrer" className="underline">{a.title}</a>
                {a.xp_before != null && a.xp_after != null && (
                  <span className="block text-xs text-muted-foreground">Next-GW projection {a.xp_before.toFixed(1)} → {a.xp_after.toFixed(1)} pts</span>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {n.kind === "trial" && (
        <Section title="Why you got this">
          <p>Your Pro trial ends <LocalTime at={d.trial_until as string} weekday />.{typeof d.expected_gain === "number" ? ` Your ${d.horizon}-week plan is worth ${(d.expected_gain as number).toFixed(1)} projected points.` : ""}</p>
        </Section>
      )}

      <div className="mt-5 flex flex-wrap gap-3">
        <Link href={act.href} className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground">{act.label}</Link>
        <Link href="/notifications" className="rounded-md border border-border px-4 py-2 text-sm">All notifications</Link>
      </div>
      <MarkRead ids={n.read_at ? [] : [n.id]} />
    </main>
  );
}
