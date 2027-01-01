import Link from "next/link";
import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { PageHeader } from "@/components/shell";
import { LocalTime } from "@/components/local-time";
import { MarkRead } from "@/components/notification-bell";
import { KIND_LABEL, NOTIFICATION_COLS, summary, type NotificationRow } from "@/lib/notifications";

export const metadata = { title: "Notifications · Point Taken" };
export const dynamic = "force-dynamic";

// Every notification Point Taken sent you, newest first, each with its reason; tap one for the full detail.
export default async function NotificationsPage() {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) redirect("/login");
  const { data, error } = await sb.from("notifications").select(NOTIFICATION_COLS).eq("shown", true)
    .order("created_at", { ascending: false }).limit(200);
  const rows = (data ?? []) as NotificationRow[];

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Notifications" />
      <p className="mt-3 text-sm text-muted-foreground">
        Every alert sent to your devices: plan changes, deadlines, player status and news for your squad. Each one says
        what it was about and why; tap it for the numbers behind it.
      </p>
      {error ? (
        <p className="mt-6 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">The notification log isn&apos;t set up yet.</p>
      ) : rows.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">
          No notifications yet. Turn them on in <Link href="/settings#notifications" className="text-brand underline">Settings</Link> to get
          plan changes, deadline reminders and injury news for your players.
        </p>
      ) : (
        <ul className="mt-5 divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          {rows.map((n) => (
            <li key={n.id}>
              <Link href={`/notifications/${n.id}`} className="block px-4 py-3 hover:bg-muted/50">
                <span className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span>{KIND_LABEL[n.kind] ?? n.kind}{n.gw ? ` · GW${n.gw}` : ""}</span>
                  <LocalTime at={n.created_at} weekday />
                </span>
                <span className={`mt-1 block ${n.read_at ? "" : "font-semibold"}`}>
                  {!n.read_at && <span aria-label="unread" className="mr-2 inline-block size-2 rounded-full bg-sky-500 align-middle" />}
                  {n.title}
                </span>
                <span className="mt-0.5 block text-sm text-muted-foreground">{summary(n)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {/* Opening the list counts as seeing the notifications that aren't about a plan change (those open their own page). */}
      <MarkRead ids={rows.filter((n) => !n.read_at && n.kind !== "plan").map((n) => n.id)} />
    </main>
  );
}
