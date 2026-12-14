import Link from "next/link";
import { FlaskConical } from "lucide-react";

// "Model: X" on every screen that shows a decision (Transfers, Chips, the This week checklist): which model the
// plan was made with. Point Taken's is the default; a Lab model shows its name (optimizer_runs.transfers.model).
export function ModelUsed({ name, className = "" }: { name?: string | null; className?: string }) {
  const own = !!name;
  return (
    <Link href="/lab" title={own ? "Made with your Model Lab model. Change it in the Lab." : "Made with Point Taken's model. Build your own in the Lab."}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${own ? "border-[#c084fc]/50 bg-[#c084fc]/10 text-foreground" : "border-border text-muted-foreground"} hover:border-[#c084fc] ${className}`}>
      <FlaskConical className="size-3.5" style={{ color: "#c084fc" }} />
      Model: <b className="font-semibold">{own ? name : "Point Taken"}</b>
    </Link>
  );
}
