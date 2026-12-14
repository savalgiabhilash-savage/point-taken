import type { Metadata } from "next";
import { LabGate, LabHeader, NeedsMigration, loadLab } from "@/components/lab-shell";
import { LabDecisions } from "@/components/lab-decisions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Decisions · Model Lab" };

// Lab › Decisions (Pro): how the optimizer plans with your model (worker optimize.apply_decisions).
export default async function LabDecisionsPage() {
  const { user, access } = await loadLab();
  const lines = ["How your plan is made: weeks ahead, hits, rolls, captain style, bank and when to play each chip", "Start from a planning style, change what you like, then Plan with these", "Not sure? Test on last season shows how these decisions would have scored"];
  if (!user || !access) {
    return (
      <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
        <LabHeader title="Decisions" lines={lines} step={2} />
        <LabGate signedIn={!!user} title="set how you plan" />
      </main>
    );
  }
  const { data: dl } = await user.sb.from("gw_deadlines").select("gw").gt("deadline", new Date().toISOString()).order("deadline").limit(1);
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
      <LabHeader title="Decisions" lines={lines} step={2} models={user.models} />
      {!user.ready ? <NeedsMigration /> : null}
      <LabDecisions models={user.models} nextGw={(dl?.[0]?.gw as number | undefined) ?? 1} />
    </main>
  );
}
