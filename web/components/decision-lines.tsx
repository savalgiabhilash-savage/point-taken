import type { Level, Lines } from "@/lib/move-risk";

const TONE: Record<Level, string> = {
  High: "bg-rose-500/15 text-rose-300",
  Med: "bg-amber-500/15 text-amber-300",
  Low: "bg-emerald-500/15 text-emerald-300",
};

/** Why + risks for an optimizer decision, folded behind an "i" button (only the label shows until opened).
 *  Native <details>, so it works in server components with no client JS. */
export function DecisionLines({ lines, label }: { lines: Lines; label?: string }) {
  return (
    <details className="group text-xs leading-snug">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden">
        {label ? <span className="font-semibold text-foreground">{label}</span> : <span className="text-muted-foreground">Why &amp; risks</span>}
        <span
          className="inline-flex size-4 items-center justify-center rounded-full border border-border text-[10px] font-bold italic text-muted-foreground group-open:border-brand group-open:text-brand"
          aria-label="Why and risks"
          title="Why and risks"
        >
          i
        </span>
      </summary>
      <div className="mt-1 space-y-0.5">
      <div className="text-muted-foreground">
        <span className="font-semibold text-foreground">Why: </span>
        {lines.why}
      </div>
      <div className="text-muted-foreground">
        <span className="font-semibold text-foreground">Risk: </span>
        {lines.risks.map((r, k) => (
          <span key={k}>
            {k ? " · " : ""}
            <span className={`mr-1 rounded px-1 py-px text-[10px] font-bold ${TONE[r.level]}`}>{r.level}</span>
            {r.text}
          </span>
        ))}
      </div>
      </div>
    </details>
  );
}
