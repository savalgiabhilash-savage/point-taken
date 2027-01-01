import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import type { Lineups } from "@/lib/lineup-status";

export type LineupRow = { id: number; name: string; role: "starter" | "bench" | "buy" };

// "Line-up risk" under the squad: your starters, bench and planned buys who are left out of the predicted XIs for
// the GW, with the source. Before line-ups are read, it says so (never "safe" without data).
export function LineupRisk({ l, rows }: { l: Lineups | null; rows: LineupRow[] }) {
  if (!l) return null;
  const out = rows.filter((r) => l.byId.get(r.id)?.named === false);
  const unknown = rows.filter((r) => r.role !== "bench" && !l.byId.has(r.id));
  const role = { starter: "starter", bench: "bench", buy: "planned buy" } as const;
  const order = { starter: 0, buy: 1, bench: 2 } as const;
  return (
    <section className="mt-3 rounded-lg border border-border bg-card p-3 text-sm" aria-label="Line-up risk">
      <h3 className="font-semibold">Line-up risk · GW{l.gw}</h3>
      {!l.any ? (
        <p className="mt-1 text-muted-foreground">Predicted line-ups for GW{l.gw} aren&apos;t out yet. They&apos;re read about a day before the deadline and again ~100 min before it.</p>
      ) : (
        <>
          {out.length === 0 ? (
            <p className="mt-1 text-muted-foreground">Every starter{rows.some((r) => r.role === "buy") ? " and planned buy" : ""} whose club&apos;s line-up is out is named in the predicted XI.</p>
          ) : (
            <ul className="mt-1.5 space-y-1">
              {out.sort((a, b) => order[a.role] - order[b.role]).map((r) => {
                const m = l.byId.get(r.id)!;
                return (
                  <li key={r.id} className={r.role === "bench" ? "text-muted-foreground" : ""}>
                    <span className="mr-1.5 inline-block rounded-sm bg-red-600 px-1 text-[10px] font-bold leading-4 text-white">NOT IN XI</span>
                    <b>{r.name}</b> ({role[r.role]})
                    {m.url ? <> · <a href={m.url} target="_blank" rel="noreferrer" className="underline">{m.source ?? "source"}</a></> : m.source ? ` · ${m.source}` : ""}
                  </li>
                );
              })}
            </ul>
          )}
          {out.some((r) => r.role !== "bench") && (
            <p className="mt-1.5 text-xs text-muted-foreground">Have a playing sub ready, or look at a transfer in <Link href="/optimizer" className="underline">Transfers</Link>. Predicted line-ups are journalists&apos; guesses, not team news.</p>
          )}
          {unknown.length > 0 && <p className="mt-1.5 text-xs text-muted-foreground">Not out yet for: {unknown.map((r) => r.name).join(", ")}.</p>}
          {l.checkedAt && <p className="mt-1 text-xs text-muted-foreground">Latest line-up article <LocalTime at={l.checkedAt} weekday />.</p>}
        </>
      )}
    </section>
  );
}
