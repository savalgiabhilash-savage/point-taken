"use client";

import * as React from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { LocalTime } from "@/components/local-time";
import { KIND_LABEL, NOTIFICATION_COLS, READ_EVENT, summary, type NotificationRow } from "@/lib/notifications";

// The header bell: an unread count, and on tap the latest 5 notifications with their reason, then "More" for the
// full log (/notifications). Each opens its own page (/notifications/<id>) with what, why and the numbers.
export function NotificationBell({ placement = "side" }: { placement?: "side" | "top" }) {
  const [rows, setRows] = React.useState<NotificationRow[] | null>(null);
  const [unread, setUnread] = React.useState(0);
  const [open, setOpen] = React.useState(false);
  const box = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const sb = createBrowserSupabase();
    const load = async () => {
      const { data: s } = await sb.auth.getSession();
      if (!s.session) return setRows(null);
      const [list, count] = await Promise.all([
        sb.from("notifications").select(NOTIFICATION_COLS).eq("shown", true).order("created_at", { ascending: false }).limit(5),
        sb.from("notifications").select("id", { count: "exact", head: true }).eq("shown", true).is("read_at", null),
      ]);
      if (list.error) return setRows(null); // table not there yet (migration 0054)
      setRows((list.data ?? []) as NotificationRow[]);
      setUnread(count.count ?? 0);
    };
    void load();
    window.addEventListener(READ_EVENT, load);
    window.addEventListener("focus", load);
    return () => {
      window.removeEventListener(READ_EVENT, load);
      window.removeEventListener("focus", load);
    };
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  if (rows === null) return null;
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        className="relative grid size-9 place-items-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground"
      >
        <Bell className="size-4" aria-hidden />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-sky-600 px-1 text-center text-[10px] font-bold leading-4 text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          // Phone top bar: pinned under the header across the screen (anchored to the bell it ran off the left edge, as
          // the account button sits to its right); sidebar: beside the bell as before.
          className={`z-50 flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-xl ${placement === "top" ? "fixed inset-x-3 top-16 max-h-[calc(100dvh-10rem)]" : "absolute left-0 mt-2 w-80 max-w-[calc(100vw-2rem)]"}`}
        >
          <p className="border-b border-border px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Notifications</p>
          {rows.length === 0 ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">No notifications yet. Plan changes, deadlines and player news for your squad will show here.</p>
          ) : (
            <ul className="min-h-0 divide-y divide-border overflow-y-auto">
              {rows.map((n) => (
                <li key={n.id}>
                  <Link href={`/notifications/${n.id}`} onClick={() => setOpen(false)} className="block px-3 py-2.5 hover:bg-muted/50">
                    <span className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>{KIND_LABEL[n.kind] ?? n.kind}{n.gw ? ` · GW${n.gw}` : ""}</span>
                      <LocalTime at={n.created_at} />
                    </span>
                    <span className={`mt-0.5 block text-sm ${n.read_at ? "" : "font-semibold"}`}>
                      {!n.read_at && <span aria-label="unread" className="mr-1.5 inline-block size-2 rounded-full bg-sky-500 align-middle" />}
                      {n.title}
                    </span>
                    <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{summary(n)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link href="/notifications" onClick={() => setOpen(false)} className="block border-t border-border px-3 py-2 text-center text-sm font-semibold text-brand hover:bg-muted/50">
            More
          </Link>
        </div>
      )}
    </div>
  );
}

/** Marks notifications read when their page is open (ids = the ones shown), then updates the bell. */
export function MarkRead({ ids }: { ids: number[] }) {
  const key = ids.join(",");
  React.useEffect(() => {
    if (!key) return;
    void createBrowserSupabase()
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .in("id", key.split(",").map(Number))
      .is("read_at", null)
      .then(() => window.dispatchEvent(new Event(READ_EVENT)));
  }, [key]);
  return null;
}
