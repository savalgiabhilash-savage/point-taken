"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

/** A dropdown that opens another view of the page (Rivals: league, manager). Each option is a link. */
export function NavSelect({ label, value, options }: { label: string; value: string; options: { href: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <label className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="text-xs text-muted-foreground">{label}</span>
      <select
        value={value}
        disabled={pending}
        onChange={(e) => { const href = e.target.value; start(() => router.push(href, { scroll: false })); }}
        className="h-11 w-full min-w-0 max-w-sm cursor-pointer truncate rounded-md border border-input bg-card px-3 text-base font-semibold text-foreground outline-none focus:border-brand disabled:opacity-60 sm:w-auto sm:min-w-64 sm:text-sm"
      >
        {options.map((o) => <option key={o.href} value={o.href}>{o.label}</option>)}
      </select>
      {pending ? <span className="text-xs text-muted-foreground" role="status">Loading…</span> : null}
    </label>
  );
}
