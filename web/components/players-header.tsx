"use client";

import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { PLAYER_VIEWS } from "@/lib/sections";
import { usePagesOff } from "@/lib/use-pages";

/** Top of the All players page: one title, then the switch between its four views. Each view keeps its own address
 *  (so old links and search results still open it) and loads only its own data. */
export function PlayersHeader({ view, children }: { view: string; children: React.ReactNode }) {
  const on = PLAYER_VIEWS.find((v) => v.href === view)!;
  const off = usePagesOff();
  const views = PLAYER_VIEWS.filter((v) => v.href === view || !off.includes(v.href)); // the ones they kept
  return (
    <>
      <PageHeader title="All players">{children}</PageHeader>
      {views.length > 1 ? <nav aria-label="Show players by" style={{ gridTemplateColumns: `repeat(${views.length}, auto)` }} className="mt-3 grid gap-1 rounded-lg border border-border bg-card p-1 sm:inline-grid">
        {views.map((v) => (
          <Link
            key={v.href}
            href={v.href}
            aria-current={v.href === view ? "page" : undefined}
            className={`press inline-flex h-10 items-center justify-center whitespace-nowrap rounded-md px-1.5 text-xs font-semibold min-[400px]:text-[13px] sm:px-4 sm:text-sm ${
              v.href === view ? "bg-brand-soft text-foreground ring-1 ring-inset ring-brand" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {v.label}
          </Link>
        ))}
      </nav> : null}
      <p className="mt-2 text-sm text-muted-foreground">{on.what}</p>
    </>
  );
}
