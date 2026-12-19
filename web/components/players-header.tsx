import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { PLAYER_VIEWS } from "@/lib/sections";

/** Top of the All players page: one title, then the switch between its four views. Each view keeps its own address
 *  (so old links and search results still open it) and loads only its own data. */
export function PlayersHeader({ view, children }: { view: (typeof PLAYER_VIEWS)[number]["href"]; children: React.ReactNode }) {
  const on = PLAYER_VIEWS.find((v) => v.href === view)!;
  return (
    <>
      <PageHeader title="All players">{children}</PageHeader>
      <nav aria-label="Show players by" className="mt-3 grid grid-cols-[auto_auto_auto_auto] gap-1 rounded-lg border border-border bg-card p-1 sm:inline-grid">
        {PLAYER_VIEWS.map((v) => (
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
      </nav>
      <p className="mt-2 text-sm text-muted-foreground">{on.what}</p>
    </>
  );
}
