import { ChevronDown, Info } from "lucide-react";

/** How-it-works text (definitions, sources, method) folded behind one small line, so a screen leads with its numbers
 *  and decisions. Warnings, reasons for a recommendation and anything the user must do stay outside it.
 *  Native <details>, so it works in server components with no client JS. */
export function Notes({ label = "How this works", className = "mt-3", children }: { label?: string; className?: string; children: React.ReactNode }) {
  return (
    <details className={`group/notes text-xs text-muted-foreground ${className}`}>
      <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 hover:text-foreground [&::-webkit-details-marker]:hidden">
        <Info className="size-3.5 shrink-0" aria-hidden />
        {label}
        <ChevronDown className="size-3.5 shrink-0 transition-transform group-open/notes:rotate-180" aria-hidden />
      </summary>
      <div className="mt-1 space-y-1 [&_ul]:space-y-1">{children}</div>
    </details>
  );
}
