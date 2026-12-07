import type { Level, Lines } from "@/lib/move-risk";

const TONE: Record<Level, string> = {
  High: "bg-rose-500/15 text-rose-300",
  Med: "bg-amber-500/15 text-amber-300",
  Low: "bg-emerald-500/15 text-emerald-300",
};

/** The two lines shown under every optimizer decision: Why, then each risk with its level. */
export function DecisionLines({ lines, label }: { lines: Lines; label?: string }) {
  return (
    <div className="space-y-0.5 text-xs leading-snug">
      {label ? <div className="font-semibold text-foreground">{label}</div> : null}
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
  );
}
