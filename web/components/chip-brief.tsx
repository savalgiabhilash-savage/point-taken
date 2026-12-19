import Link from "next/link";
import type { ChipBrief } from "@/lib/chip-brief";

/** A chip's reasons in two to four lines, then the link to the full case on the Chips page. */
export function ChipBriefLines({ b, className = "" }: { b: ChipBrief; className?: string }) {
  const playing = b.status === "now" || b.status === "planned";
  return (
    <ul className={`space-y-0.5 text-sm text-muted-foreground ${className}`}>
      {b.call ? <li>• {b.call}</li> : null}
      {b.why.slice(0, playing || !b.call ? 2 : 1).map((w) => <li key={w}>• {w}</li>)}
      {playing && b.risk ? <li>• Risk: {b.risk}</li> : null}
      <li><Link href={b.href} className="inline-flex min-h-8 items-center font-semibold text-brand hover:underline">Full case for {b.chip} →</Link></li>
    </ul>
  );
}

const signed = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)}`;

/** "Planned for GW21 · +15.3 pts" */
export const briefStatus = (b: ChipBrief) =>
  `${b.active ? `Active in GW${b.gw}` : b.status === "now" ? `Play it in GW${b.gw}` : b.status === "planned" ? `Planned for GW${b.gw}` : b.early ? "Too early to pick a week" : b.status === "hold" && b.gain <= 0 ? `No week worth it yet · best GW${b.gw}` : b.opens ? `Best so far GW${b.gw}` : `${b.keep} · best GW${b.gw}`}${b.early ? "" : ` · ${signed(b.gain)} pts`}`;
